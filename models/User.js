
const mongoose = require("mongoose");

const userSchema = new mongoose.Schema({

    name: {
        type: String,
        required: false,
        default: ""
    },

    email: {
        type: String,
        required: true,
        unique: true,
        lowercase: true,
        trim: true
    },

    password: {
        type: String,
        required: false,
        default: ""
    },

    otp: {
        type: String,
        default: null
    },

    otpExpiry: {
        type: Date,
        default: null
    },

    isVerified: {
        type: Boolean,
        default: false
    },

    role: {
        type: String,
        default: "student"
    },

    isActive: {
        type: Boolean,
        default: true
    },

    // Subscription Details
    subscriptionStatus: {
        type: String,
        enum: ["inactive", "active", "expired"],
        default: "inactive"
    },

    subscriptionPlan: {
        type: String,
        enum: ["monthly", "six_month", null],
        default: null
    },

    subscriptionStartDate: {
        type: Date,
        default: null
    },

    subscriptionEndDate: {
        type: Date,
        default: null
    }

}, {
    timestamps: true
});

module.exports = mongoose.model("User", userSchema);
