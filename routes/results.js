
"use strict";

const express = require("express");
const mongoose = require("mongoose");
const Result = require("../models/Result");

const { userAuth } = require("../middleware/userAuth");
const { premiumAuth } = require("../middleware/premiumAuth");

const router = express.Router();

// Save result — active subscription required
router.post("/", userAuth, premiumAuth, async (req, res) => {
  try {
    const result = new Result({
      ...req.body,
      user: req.user._id,
    });

    await result.save();

    return res.status(201).json({
      message: "Result saved",
      result,
    });
  } catch (error) {
    console.error("Result save error:", error);

    return res.status(500).json({
      message: "Unable to save result",
    });
  }
});

// Get complete result details — owner only
router.get("/detail/:id", userAuth, premiumAuth, async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        message: "Invalid result ID",
      });
    }

    const result = await Result.findOne({
      _id: id,
      user: req.user._id,
    }).lean();

    if (!result) {
      return res.status(404).json({
        message: "Result not found",
      });
    }

    return res.json(result);
  } catch (error) {
    console.error("Result detail error:", error);

    return res.status(500).json({
      message: "Unable to fetch result",
    });
  }
});

// Get logged-in user's results
router.get("/:userId", userAuth, premiumAuth, async (req, res) => {
  try {
    const { userId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({
        message: "Invalid user ID",
      });
    }

    if (userId !== req.user._id.toString()) {
      return res.status(403).json({
        message: "You cannot access another user's results",
      });
    }

    const results = await Result.find({
      user: req.user._id,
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
      message: "Unable to fetch results",
    });
  }
});

module.exports = router;
