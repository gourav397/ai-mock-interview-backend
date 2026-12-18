
"use strict";

const express = require("express");
const mongoose = require("mongoose");
const Result = require("../models/Result");

const router = express.Router();

// Save test result
router.post("/", async (req, res) => {
  try {
    const result = new Result(req.body);
    await result.save();

    return res.status(201).json({
      message: "Result saved",
      result,
    });
  } catch (error) {
    console.error("Result save error:", error);

    return res.status(500).json({
      message: error.message,
    });
  }
});

// Get complete result details
router.get("/detail/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        message: "Invalid result ID",
      });
    }

    const result = await Result.findById(id).lean();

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

// Get all results for a user
router.get("/:userId", async (req, res) => {
  try {
    const { userId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({
        message: "Invalid user ID",
      });
    }

    const results = await Result.find({
  user: userId,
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
