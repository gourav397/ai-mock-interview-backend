
"use strict";

const { verifyToken } = require("../config/jwt");
const User = require("../models/User");

async function premiumAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization;

    if (
      typeof authHeader !== "string" ||
      !authHeader.startsWith("Bearer ")
    ) {
      return res.status(401).json({
        success: false,
        code: "AUTHENTICATION_REQUIRED",
        message: "Please login to access AI Interview.",
      });
    }

    const token = authHeader.slice(7).trim();

    if (!token) {
      return res.status(401).json({
        success: false,
        code: "TOKEN_MISSING",
        message: "Login token is missing.",
      });
    }

    const decoded = verifyToken(token);

    const userId =
      decoded?.id ||
      decoded?._id ||
      decoded?.userId;

    if (!userId) {
      return res.status(401).json({
        success: false,
        code: "TOKEN_ID_MISSING",
        message: "Invalid login identity.",
      });
    }

    // Always verify the actual account from MongoDB.
    const user = await User.findById(userId).select(
      "_id name email role isActive subscriptionStatus subscriptionPlan subscriptionStartDate subscriptionEndDate"
    );

    if (!user) {
      return res.status(401).json({
        success: false,
        code: "USER_NOT_FOUND",
        message: "Account not found. Please login again.",
      });
    }

    if (user.isActive === false) {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_DISABLED",
        message: "Your account is disabled.",
      });
    }

    const role = String(user.role || "student").toLowerCase();

    // Actual database owner/admin accounts can access premium APIs.
    if (role === "owner" || role === "admin") {
      req.user = {
        authenticated: true,
        userId: String(user._id),
        id: String(user._id),
        email: user.email,
        name: user.name,
        role,
        isOwner: true,
        isAdmin: role === "admin",
      };

      return next();
    }

    const now = new Date();
    const endDate = user.subscriptionEndDate
      ? new Date(user.subscriptionEndDate)
      : null;

    if (
      user.subscriptionStatus !== "active" ||
      !endDate ||
      Number.isNaN(endDate.getTime()) ||
      endDate <= now
    ) {
      if (
        user.subscriptionStatus === "active" &&
        endDate &&
        !Number.isNaN(endDate.getTime()) &&
        endDate <= now
      ) {
        await User.updateOne(
          { _id: user._id },
          { $set: { subscriptionStatus: "expired" } }
        );
      }

      return res.status(403).json({
        success: false,
        code: "PREMIUM_REQUIRED",
        premiumRequired: true,
        message: "Active Premium subscription required.",
      });
    }

    req.user = {
      authenticated: true,
      userId: String(user._id),
      id: String(user._id),
      email: user.email,
      name: user.name,
      role,
      isPremium: true,
      subscriptionPlan: user.subscriptionPlan,
      subscriptionEndDate: endDate,
    };

    return next();
  } catch (error) {
    if (
      error?.name === "TokenExpiredError" ||
      error?.code === "ERR_JWT_EXPIRED"
    ) {
      return res.status(401).json({
        success: false,
        code: "TOKEN_EXPIRED",
        message: "Login expired. Please login again.",
      });
    }

    if (
      error?.name === "JsonWebTokenError" ||
      error?.code === "ERR_JWT_INVALID" ||
      error?.code === "ERR_JWS_SIGNATURE_VERIFICATION_FAILED"
    ) {
      return res.status(401).json({
        success: false,
        code: "TOKEN_INVALID",
        message: "Invalid login token.",
      });
    }

    console.error("PREMIUM AUTH ERROR:", error.message);

    return res.status(500).json({
      success: false,
      code: "PREMIUM_AUTH_ERROR",
      message: "Unable to verify Premium access.",
    });
  }
}

module.exports = { premiumAuth };
