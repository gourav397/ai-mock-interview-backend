"use strict";

const mongoose = require("mongoose");

const supportTicketSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    category: {
      type: String,
      required: true,
      enum: [
        "Login & Account",
        "Subscription & Payment",
        "Practice Test",
        "AI Interview",
        "Quiz Battle",
        "Resume Upload",
        "Technical Issue",
        "Other",
      ],
    },

    subject: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },

    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 5000,
    },

    screenshot: {
      url: {
        type: String,
        default: null,
      },
      publicId: {
        type: String,
        default: null,
      },
    },

    status: {
      type: String,
      enum: ["pending", "in_progress", "resolved"],
      default: "pending",
      index: true,
    },

    adminReply: {
      type: String,
      default: "",
      trim: true,
      maxlength: 5000,
    },

    resolvedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

supportTicketSchema.index({ createdAt: -1 });

module.exports = mongoose.model(
  "SupportTicket",
  supportTicketSchema
);