
const mongoose = require("mongoose");

const resultSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
    index: false,
  },

  category: {
    type: String,
    required: true,
  },

  difficulty: {
    type: String,
    default: "Medium",
  },

  totalQuestions: {
    type: Number,
    required: true,
  },

  score: {
    type: Number,
    required: true,
  },

  percentage: {
    type: Number,
  },

  correctQuestions: {
    type: Number,
    default: 0,
  },

  wrongQuestions: {
    type: Number,
    default: 0,
  },

  skippedQuestions: {
    type: Number,
    default: 0,
  },

  performance: {
    type: String,
    default: "",
  },

  questionsData: {
    type: mongoose.Schema.Types.Mixed,
    default: [],
  },

  createdAt: {
    type: Date,
    default: Date.now,
    index: false,
  },
});

// Optimized user-wise results lookup and newest-first sorting
resultSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model("Result", resultSchema);
