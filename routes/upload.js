
const express = require("express");
const multer = require("multer");
const path = require("path");
const fs = require("fs");

const extractText = require("../utils/extractText");
const Resume = require("../models/Resume");
const {
  generateResumeQuestionsFast,
} = require("../utils/aiGenerator");

const router = express.Router();

const UPLOAD_DIR = path.join(__dirname, "..", "uploads");

if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    cb(null, `${Date.now()}${path.extname(file.originalname)}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = [".pdf", ".docx", ".txt"];
    const ext = path.extname(file.originalname).toLowerCase();

    if (!allowed.includes(ext)) {
      return cb(new Error("Only PDF, DOCX and TXT files are supported"));
    }

    cb(null, true);
  },
});

function getQuestionCount(pageCount) {
  const pages = Math.max(1, Number(pageCount) || 1);
  return Math.min(10 + (pages - 1) * 5, 50);
}

router.post("/resume", upload.single("resume"), async (req, res) => {
  let uploadedPath = null;

  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "No file uploaded",
      });
    }

    uploadedPath = req.file.path;

    const extracted = await extractText.withMetadata(uploadedPath);
    const extractedText = extracted.text || "";
    const pageCount = extracted.pageCount || 1;

    if (extractedText.trim().length < 50) {
      return res.status(400).json({
        success: false,
        message:
          "Resume text extract nahi hua. Text-based PDF, DOCX ya TXT upload karein. Scanned image PDF supported nahi hai.",
      });
    }

    const questionCount = getQuestionCount(pageCount);

    console.log(
      `[UPLOAD] Pages=${pageCount}, TargetQuestions=${questionCount}`
    );

    const questions = await generateResumeQuestionsFast(
      extractedText,
      questionCount
    );

    const safeQuestions = (Array.isArray(questions) ? questions : [])
      .filter(
        (q) =>
          q &&
          q.question &&
          Array.isArray(q.options) &&
          q.options.length === 4 &&
          q.correctAnswer &&
          q.options.some((op) => op.text === q.correctAnswer)
      )
      .map((q) => ({
        question: String(q.question),
        type: q.type || "technical",
        topic: q.topic || "",
        page: q.page || 1,
        difficulty: q.difficulty || "Medium",
        options: q.options.map((op) => ({
          text: String(op.text || ""),
          explanation: String(op.explanation || ""),
        })),
        correctAnswer: String(q.correctAnswer),
      }));

    console.log(
      `[UPLOAD] Generated ${safeQuestions.length}/${questionCount} valid questions`
    );

    if (!safeQuestions.length) {
      return res.status(503).json({
        success: false,
        message:
          "AI valid resume questions generate nahi kar paya. Thodi der baad retry karein.",
        questions: [],
      });
    }

    const resume = await Resume.create({
      filename: req.file.filename,
      text: extractedText,
      questions: safeQuestions,
    });

    return res.json({
      success: true,
      message: "Resume analyzed",
      resumeId: resume._id,
      pageCount,
      requestedQuestions: questionCount,
      generatedQuestions: safeQuestions.length,
      questions: safeQuestions,
      extractedText,
    });
  } catch (err) {
    console.error("[UPLOAD ERROR]", err.message);

    return res.status(500).json({
      success: false,
      message: err.message || "Resume upload failed",
    });
  } finally {
    if (uploadedPath) {
      try {
        if (fs.existsSync(uploadedPath)) {
          fs.unlinkSync(uploadedPath);
        }
      } catch (cleanupError) {
        console.warn(
          "[UPLOAD] Temporary file cleanup failed:",
          cleanupError.message
        );
      }
    }
  }
});

module.exports = router;
