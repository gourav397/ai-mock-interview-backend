
"use strict";

const express = require("express");
const mongoose = require("mongoose");

const StudyNote = require("../models/StudyNote");
const { userAuth } = require("../middleware/userAuth");
const { ownerAuth } = require("../middleware/ownerAuth");

const router = express.Router();

const SUBJECTS = [
  "Haryana GK",
  "General Knowledge",
  "Reasoning",
  "Mathematics",
  "General Science",
  "Current Affairs",
];

const BULK_LIMIT = 100;

function getUserId(req) {
  return (
    req.user?._id ||
    req.user?.id ||
    req.user?.userId ||
    req.owner?._id ||
    req.owner?.id ||
    null
  );
}

function validId(id) {
  return mongoose.Types.ObjectId.isValid(id);
}

function normalize(value = "") {
  return String(value)
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

function handleError(res, error) {
  console.error("STUDY NOTES ERROR:", error);

  if (error.code === 11000) {
    return res.status(409).json({
      success: false,
      message: "Notes already exist for this topic and language.",
    });
  }

  if (error.name === "ValidationError") {
    return res.status(400).json({
      success: false,
      message: error.message,
    });
  }

  return res.status(500).json({
    success: false,
    message: "Unable to process study notes.",
  });
}

// ======================================================
// STUDENT: GET PUBLISHED NOTES
// ======================================================

router.get("/", userAuth, async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));

    const filter = {
      examCategory: "Group D",
      isPublished: true,
    };

    if (req.query.subject) {
      if (!SUBJECTS.includes(req.query.subject)) {
        return res.status(400).json({
          success: false,
          message: "Invalid subject.",
        });
      }
      filter.subject = req.query.subject;
    }

    if (req.query.topic) {
      filter.topic = String(req.query.topic).trim();
    }

    if (req.query.language) {
      filter.language = req.query.language;
    }

    const [notes, total] = await Promise.all([
      StudyNote.find(filter)
        .select("-createdBy")
        .sort({ subject: 1, topic: 1, title: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      StudyNote.countDocuments(filter),
    ]);

    return res.json({
      success: true,
      notes,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    return handleError(res, error);
  }
});

// ======================================================
// STUDENT: GET ONE PUBLISHED NOTE
// ======================================================

router.get("/:id", userAuth, async (req, res) => {
  try {
    if (!validId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid notes ID.",
      });
    }

    const note = await StudyNote.findOne({
      _id: req.params.id,
      examCategory: "Group D",
      isPublished: true,
    })
      .select("-createdBy")
      .lean();

    if (!note) {
      return res.status(404).json({
        success: false,
        message: "Published notes not found.",
      });
    }

    return res.json({ success: true, note });
  } catch (error) {
    return handleError(res, error);
  }
});

// ======================================================
// ADMIN: GET ALL NOTES
// ======================================================

router.get("/admin/all", ownerAuth, async (req, res) => {
  try {
    const notes = await StudyNote.find({
      examCategory: "Group D",
    })
      .sort({ subject: 1, topic: 1, createdAt: -1 })
      .lean();

    return res.json({
      success: true,
      total: notes.length,
      notes,
    });
  } catch (error) {
    return handleError(res, error);
  }
});

// ======================================================
// ADMIN: CREATE NOTES
// PYQs are deliberately created empty.
// They are appended separately in batches.
// ======================================================

router.post("/", ownerAuth, async (req, res) => {
  try {
    const {
      subject,
      topic,
      title,
      description,
      language,
      sections,
      importantFacts,
      formulas,
      revisionNotes,
      estimatedReadingMinutes,
    } = req.body;

    if (!SUBJECTS.includes(subject)) {
      return res.status(400).json({
        success: false,
        message: "Valid Group D subject is required.",
      });
    }

    if (!topic || !String(topic).trim()) {
      return res.status(400).json({
        success: false,
        message: "Topic is required.",
      });
    }

    if (!title || !String(title).trim()) {
      return res.status(400).json({
        success: false,
        message: "Notes title is required.",
      });
    }

    const note = await StudyNote.create({
      examCategory: "Group D",
      subject,
      topic: String(topic).trim(),
      title: String(title).trim(),
      description,
      language,
      sections,
      importantFacts,
      formulas,
      pyqs: [],
      revisionNotes,
      estimatedReadingMinutes,
      isPublished: false,
      createdBy: getUserId(req),
    });

    return res.status(201).json({
      success: true,
      message: "Study notes created successfully.",
      note,
    });
  } catch (error) {
    return handleError(res, error);
  }
});

// ======================================================
// ADMIN: APPEND PYQs — MAXIMUM 100 PER REQUEST
// Never replaces existing PYQs.
// ======================================================

router.post("/:id/pyqs/bulk", ownerAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const { pyqs } = req.body;

    if (!validId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid Study Note ID.",
      });
    }

    if (!Array.isArray(pyqs) || pyqs.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Please provide questions.",
      });
    }

    if (pyqs.length > BULK_LIMIT) {
      return res.status(400).json({
        success: false,
        message: `Maximum ${BULK_LIMIT} questions allowed per batch.`,
      });
    }

    const note = await StudyNote.findOne({
      _id: id,
      examCategory: "Group D",
    });

    if (!note) {
      return res.status(404).json({
        success: false,
        message: "Study note not found.",
      });
    }

    const existingQuestions = new Set(
      (note.pyqs || []).map((item) => normalize(item.question))
    );

    const seenInBatch = new Set();
    const accepted = [];

    let duplicateCount = 0;
    let invalidCount = 0;

    for (const item of pyqs) {
      const question = String(item?.question || "").trim();

      const options = Array.isArray(item?.options)
        ? item.options.map((value) => String(value || "").trim())
        : [];

      const answer = String(item?.correctAnswer || "").trim();

      if (
        !question ||
        options.length !== 4 ||
        options.some((option) => !option) ||
        !answer
      ) {
        invalidCount++;
        continue;
      }

      const answerIndex = /^[A-D]$/i.test(answer)
        ? answer.toUpperCase().charCodeAt(0) - 65
        : -1;

      const correctAnswer =
        answerIndex >= 0
          ? options[answerIndex]
          : options.find(
              (option) => normalize(option) === normalize(answer)
            );

      if (!correctAnswer) {
        invalidCount++;
        continue;
      }

      const key = normalize(question);

      if (!key) {
        invalidCount++;
        continue;
      }

      if (existingQuestions.has(key) || seenInBatch.has(key)) {
        duplicateCount++;
        continue;
      }

      seenInBatch.add(key);

            const date = String(item.date || "").trim();
      const shift = String(item.shift || "").trim();

      const dateYearMatch = date.match(/\b(19|20|21)\d{2}\b/);

      const yearValue =
        item.year || (dateYearMatch ? Number(dateYearMatch[0]) : null);

      const year =
        Number.isInteger(Number(yearValue)) &&
        Number(yearValue) >= 1900 &&
        Number(yearValue) <= 2100
          ? Number(yearValue)
          : null;

      accepted.push({
        question,
        options,
        correctAnswer,
        explanation: String(item.explanation || "").trim(),
        exam: String(item.exam || "").trim(),
        year,
        date,
        shift,
        source: String(item.source || "").trim(),
        verified: Boolean(item.verified),
      });
    }

    if (accepted.length > 0) {
      // Append only. Existing questions are never replaced.
      await StudyNote.updateOne(
        { _id: id, examCategory: "Group D" },
        { $push: { pyqs: { $each: accepted } } },
        { runValidators: true }
      );
    }

    const updated = await StudyNote.findById(id).select("pyqs").lean();

    return res.json({
      success: true,
      addedCount: accepted.length,
      duplicateCount,
      invalidCount,
      totalQuestions: updated?.pyqs?.length || 0,
      message: `${accepted.length} questions added successfully.`,
    });
  } catch (error) {
    console.error("Bulk PYQ import error:", error);
    return handleError(res, error);
  }
});

// ======================================================
// ADMIN: EDIT NOTES
// IMPORTANT: pyqs is intentionally NOT an allowed field.
// Use the append-only bulk route for all PYQ additions.
// ======================================================

router.patch("/:id", ownerAuth, async (req, res) => {
  try {
    if (!validId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid notes ID.",
      });
    }

    const allowedFields = [
      "subject",
      "topic",
      "title",
      "description",
      "language",
      "sections",
      "importantFacts",
      "formulas",
      "revisionNotes",
      "estimatedReadingMinutes",
    ];

    const updates = {};

    for (const field of allowedFields) {
      if (Object.prototype.hasOwnProperty.call(req.body, field)) {
        updates[field] = req.body[field];
      }
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        success: false,
        message: "No valid fields provided for update.",
      });
    }

    if (updates.subject && !SUBJECTS.includes(updates.subject)) {
      return res.status(400).json({
        success: false,
        message: "Invalid subject.",
      });
    }

    if (updates.topic !== undefined) {
      updates.topic = String(updates.topic).trim();
      if (!updates.topic) {
        return res.status(400).json({
          success: false,
          message: "Topic cannot be empty.",
        });
      }
    }

    if (updates.title !== undefined) {
      updates.title = String(updates.title).trim();
      if (!updates.title) {
        return res.status(400).json({
          success: false,
          message: "Title cannot be empty.",
        });
      }
    }

    const note = await StudyNote.findOneAndUpdate(
      {
        _id: req.params.id,
        examCategory: "Group D",
      },
      { $set: updates },
      {
        new: true,
        runValidators: true,
      }
    );

    if (!note) {
      return res.status(404).json({
        success: false,
        message: "Notes not found.",
      });
    }

    return res.json({
      success: true,
      message: "Study notes updated successfully.",
      note,
    });
  } catch (error) {
    return handleError(res, error);
  }
});

// ======================================================
// ADMIN: PUBLISH / UNPUBLISH
// ======================================================

router.patch("/:id/publish", ownerAuth, async (req, res) => {
  try {
    if (!validId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid notes ID.",
      });
    }

    if (typeof req.body.isPublished !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "isPublished must be true or false.",
      });
    }

    const note = await StudyNote.findOneAndUpdate(
      {
        _id: req.params.id,
        examCategory: "Group D",
      },
      { $set: { isPublished: req.body.isPublished } },
      { new: true }
    );

    if (!note) {
      return res.status(404).json({
        success: false,
        message: "Notes not found.",
      });
    }

    return res.json({
      success: true,
      message: req.body.isPublished
        ? "Notes published successfully."
        : "Notes unpublished successfully.",
      note,
    });
  } catch (error) {
    return handleError(res, error);
  }
});


// ======================================================
// ADMIN: DELETE ALL GROUP D PYQs
// Keeps Study Notes and all other note content safe.
// ======================================================

router.delete("/admin/pyqs/all", ownerAuth, async (req, res) => {
  try {
    const result = await StudyNote.updateMany(
      { examCategory: "Group D" },
      { $set: { pyqs: [] } }
    );

    return res.json({
      success: true,
      message: "All Group D PYQs deleted. Study Notes are safe.",
      notesUpdated: result.modifiedCount,
    });
  } catch (error) {
    return handleError(res, error);
  }
});


// ======================================================
// ADMIN: DELETE NOTES
// ======================================================

router.delete("/:id", ownerAuth, async (req, res) => {
  try {
    if (!validId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid notes ID.",
      });
    }

    const note = await StudyNote.findOneAndDelete({
      _id: req.params.id,
      examCategory: "Group D",
    });

    if (!note) {
      return res.status(404).json({
        success: false,
        message: "Notes not found.",
      });
    }

    return res.json({
      success: true,
      message: "Study notes deleted successfully.",
    });
  } catch (error) {
    return handleError(res, error);
  }
});

module.exports = router;
