
"use strict";

const express = require("express");
const mongoose = require("mongoose");
const Result = require("../models/Result");

const { userAuth } = require("../middleware/userAuth");
const { premiumAuth } = require("../middleware/premiumAuth");

const router = express.Router();

// Get authenticated database user ID
function getUserId(req) {
  return req.user?.userId || req.user?.id || null;
}

// Save result
router.post("/", userAuth, premiumAuth, async (req, res) => {
  try {
    const userId = getUserId(req);

    if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(401).json({
        success: false,
        message: "Valid student authentication required",
      });
    }

    const result = new Result({
      ...req.body,
      user: userId,
    });

    await result.save();

    return res.status(201).json({
      success: true,
      message: "Result saved",
      result,
    });
  } catch (error) {
    console.error("Result save error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to save result",
    });
  }
});

// Get complete result details — owner only
router.get("/detail/:id", userAuth, premiumAuth, async (req, res) => {
  try {
    const userId = getUserId(req);
    const { id } = req.params;

    if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(401).json({
        success: false,
        message: "Valid student authentication required",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid result ID",
      });
    }

    const result = await Result.findOne({
      _id: id,
      user: userId,
    }).lean();

    if (!result) {
      return res.status(404).json({
        success: false,
        message: "Result not found",
      });
    }

    return res.json(result);
  } catch (error) {
    console.error("Result detail error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch result",
    });
  }
});

// Get logged-in user's results
router.get("/:userId", userAuth, premiumAuth, async (req, res) => {
  try {
    const authenticatedUserId = getUserId(req);
    const { userId } = req.params;

    if (
      !authenticatedUserId ||
      !mongoose.Types.ObjectId.isValid(authenticatedUserId)
    ) {
      return res.status(401).json({
        success: false,
        message: "Valid student authentication required",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID",
      });
    }

    if (userId !== String(authenticatedUserId)) {
      return res.status(403).json({
        success: false,
        message: "You cannot access another user's results",
      });
    }

    const results = await Result.find({
      user: authenticatedUserId,
    })
      .select(
        "_id user category difficulty totalQuestions score percentage correctQuestions wrongQuestions skippedQuestions performance createdAt"
      )
      .sort({ createdAt: -1 })
      .lean();

    return res.json(results);
  } catch (error) {
    console.error("Results fetch error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch results",
    });
  }
});

module.exports = router;
