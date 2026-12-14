
const mongoose = require("mongoose");

const subscriptionRequestSchema = new mongoose.Schema({

    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        index: true
    },

    plan: {
        type: String,
        enum: ["monthly", "six_month"],
        required: true
    },

    amount: {
        type: Number,
        required: true
    },

    utrNumber: {
        type: String,
        required: true,
        trim: true
    },

    paymentStatus: {
        type: String,
        enum: ["pending", "approved", "rejected"],
        default: "pending"
    },

    ownerNote: {
        type: String,
        default: ""
    },

    verifiedAt: {
        type: Date,
        default: null
    }

}, {
    timestamps: true
});

module.exports = mongoose.model(
    "SubscriptionRequest",
    subscriptionRequestSchema
);
