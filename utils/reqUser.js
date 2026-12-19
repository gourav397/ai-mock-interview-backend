
"use strict";

const { verifyToken } = require("../config/jwt");

// Authenticated middleware ka user context pehle use karo.
function getUser(req) {
  if (req.user && (req.user._id || req.user.id || req.user.userId)) {
    const id =
      req.user._id ||
      req.user.id ||
      req.user.userId;

    return {
      ...req.user,
      _id: id,
      id: String(id),
    };
  }

  // Fallback: centralized JWT verifier.
  const authHeader = req.headers.authorization || "";

  if (!authHeader.startsWith("Bearer ")) {
    return null;
  }

  try {
    const token = authHeader.slice(7).trim();
    const decoded = verifyToken(token);

    const id =
      decoded.id ||
      decoded._id ||
      decoded.userId;

    if (!id) return null;

    return {
      _id: id,
      id: String(id),
      email: decoded.email || null,
      role: decoded.role || "student",
    };
  } catch {
    return null;
  }
}

module.exports = { getUser };
