
const express = require("express");
const crypto = require("crypto");
const bcrypt = require("bcrypt");

const User = require("../models/User");
const PasswordReset = require("../models/PasswordReset");
const sendOTP = require("../utils/sendOTP");

const router = express.Router();

const OTP_EXPIRY = 5 * 60 * 1000;
const RESET_TOKEN_EXPIRY = 10 * 60 * 1000;

// Generate secure 6-digit OTP
function generateOTP() {
  return crypto.randomInt(100000, 1000000).toString();
}

// Hash OTP / reset token
function hashValue(value) {
  return crypto
    .createHash("sha256")
    .update(value)
    .digest("hex");
}

// =====================================================
// 1. FORGOT PASSWORD — SEND OTP
// POST /api/auth/forgot-password
// =====================================================

router.post("/forgot-password", async (req, res) => {
  try {
    const { email } = req.body;

    if (!email || typeof email !== "string") {
      return res.status(400).json({
        success: false,
        message: "Email required",
      });
    }

    const cleanEmail = email.trim().toLowerCase();

    const user = await User.findOne({
      email: cleanEmail,
    });

    // Do not reveal whether an account exists
    if (!user) {
      return res.json({
        success: true,
        message: "If the account exists, an OTP will be sent.",
      });
    }

    // Rate limit: one OTP request per 60 seconds
    const existing = await PasswordReset.findOne({
      email: cleanEmail,
    });

    if (
      existing &&
      Date.now() - existing.updatedAt.getTime() < 60000
    ) {
      return res.status(429).json({
        success: false,
        message: "Please wait 60 seconds before requesting another OTP.",
      });
    }

    const otp = generateOTP();

    await PasswordReset.findOneAndUpdate(
      { email: cleanEmail },
      {
        $set: {
          otpHash: hashValue(otp),
          expiry: new Date(Date.now() + OTP_EXPIRY),
          attempts: 0,
          resetTokenHash: null,
          resetTokenExpiry: null,
        },
      },
      {
        upsert: true,
        new: true,
        setDefaultsOnInsert: true,
      }
    );

    try {
      await sendOTP(cleanEmail, otp);
    } catch (emailError) {
      await PasswordReset.deleteOne({
        email: cleanEmail,
      });

      throw emailError;
    }

    return res.json({
      success: true,
      message: "If the account exists, an OTP will be sent.",
    });

  } catch (error) {
    console.error("FORGOT PASSWORD ERROR:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to process password reset.",
    });
  }
});

// =====================================================
// 2. VERIFY RESET OTP
// POST /api/auth/verify-reset-otp
// =====================================================

router.post("/verify-reset-otp", async (req, res) => {
  try {
    const { email, otp } = req.body;

    if (
      !email ||
      typeof email !== "string" ||
      !/^\d{6}$/.test(String(otp || ""))
    ) {
      return res.status(400).json({
        success: false,
        message: "Valid email and 6-digit OTP required.",
      });
    }

    const cleanEmail = email.trim().toLowerCase();

    const reset = await PasswordReset.findOne({
      email: cleanEmail,
    });

    if (!reset) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired OTP.",
      });
    }

    if (reset.expiry.getTime() < Date.now()) {
      await PasswordReset.deleteOne({ email: cleanEmail });

      return res.status(400).json({
        success: false,
        message: "OTP expired. Request a new OTP.",
      });
    }

    if (reset.attempts >= 5) {
      await PasswordReset.deleteOne({ email: cleanEmail });

      return res.status(429).json({
        success: false,
        message: "Too many incorrect attempts. Request a new OTP.",
      });
    }

    if (reset.otpHash !== hashValue(String(otp))) {
      reset.attempts += 1;
      await reset.save();

      return res.status(400).json({
        success: false,
        message: "Invalid OTP.",
      });
    }

    const resetToken = crypto.randomBytes(32).toString("hex");

    reset.otpHash = "VERIFIED";
    reset.resetTokenHash = hashValue(resetToken);
    reset.resetTokenExpiry = new Date(
      Date.now() + RESET_TOKEN_EXPIRY
    );

    await reset.save();

    return res.json({
      success: true,
      message: "OTP verified successfully.",
      resetToken,
    });

  } catch (error) {
    console.error("VERIFY RESET OTP ERROR:", error.message);

    return res.status(500).json({
      success: false,
      message: "OTP verification failed.",
    });
  }
});

// =====================================================
// 3. RESET PASSWORD
// POST /api/auth/reset-password
// =====================================================

router.post("/reset-password", async (req, res) => {
  try {
    const {
      email,
      resetToken,
      newPassword,
    } = req.body;

    if (
      !email ||
      typeof email !== "string" ||
      !resetToken ||
      typeof resetToken !== "string" ||
      !newPassword ||
      typeof newPassword !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Email, reset token and new password required.",
      });
    }

    if (newPassword.length < 8 || newPassword.length > 128) {
      return res.status(400).json({
        success: false,
        message: "Password must be 8 to 128 characters.",
      });
    }

    const cleanEmail = email.trim().toLowerCase();

    const reset = await PasswordReset.findOne({
      email: cleanEmail,
      otpHash: "VERIFIED",
      resetTokenHash: hashValue(resetToken),
    });

    if (
      !reset ||
      !reset.resetTokenExpiry ||
      reset.resetTokenExpiry.getTime() < Date.now()
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired reset session. Verify OTP again.",
      });
    }

    const user = await User.findOne({
      email: cleanEmail,
    });

    if (!user) {
      return res.status(400).json({
        success: false,
        message: "Unable to reset password.",
      });
    }

    user.password = await bcrypt.hash(newPassword, 10);
    await user.save();

    await PasswordReset.deleteOne({
      email: cleanEmail,
    });

    return res.json({
      success: true,
      message: "Password reset successfully. Please login with your new password.",
    });

  } catch (error) {
    console.error("RESET PASSWORD ERROR:", error.message);

    return res.status(500).json({
      success: false,
      message: "Password reset failed.",
    });
  }
});

module.exports = router;
