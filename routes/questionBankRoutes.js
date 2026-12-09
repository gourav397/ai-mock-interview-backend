
const express = require("express");
const router = express.Router();

const QuestionBank = require("../models/QuestionBank");
const { keyManager } = require("../config/geminiKeys");

const VALID_DIFFICULTIES = ["Easy", "Medium", "Hard"];

function normalizeTopic(value) {
  return String(value || "")
    .normalize("NFKC")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("en");
}

function shuffle(array) {
  const result = [...array];

  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }

  return result;
}

// GET /api/question-banks/status
router.get("/status", async (req, res) => {
  try {
    const banks = await QuestionBank.find(
      {},
      "category difficulty questions updatedAt"
    ).lean();

    const perDifficulty = { Easy: 0, Medium: 0, Hard: 0 };
    const categoryMap = new Map();
    let totalQuestions = 0;

    for (const bank of banks) {
      const count = Array.isArray(bank.questions)
        ? bank.questions.length
        : 0;

      totalQuestions += count;

      if (perDifficulty[bank.difficulty] !== undefined) {
        perDifficulty[bank.difficulty]++;
      }

      if (!categoryMap.has(bank.category)) {
        categoryMap.set(bank.category, {
          category: bank.category,
          counts: { Easy: 0, Medium: 0, Hard: 0 },
          total: 0,
        });
      }

      const category = categoryMap.get(bank.category);

      if (category.counts[bank.difficulty] !== undefined) {
        category.counts[bank.difficulty] = count;
      }

      category.total += count;
    }

    return res.json({
      gemini: keyManager.stats(),
      totalBanks: banks.length,
      totalQuestions,
      banksWithQuestions: perDifficulty,
      categories: [...categoryMap.values()],
    });
  } catch (err) {
    console.error("Question bank status error:", err);
    return res.status(500).json({ message: err.message });
  }
});

// GET /api/question-banks/overview
router.get("/overview", async (req, res) => {
  try {
    const banks = await QuestionBank.find(
      {},
      "category difficulty questions"
    ).lean();

    return res.json(
      banks.map(bank => ({
        category: bank.category,
        difficulty: bank.difficulty,
        count: Array.isArray(bank.questions)
          ? bank.questions.length
          : 0,
      }))
    );
  } catch (err) {
    console.error("Question bank overview error:", err);
    return res.status(500).json({ message: err.message });
  }
});

// GET /api/question-banks/get
router.get("/get", async (req, res) => {
  try {
    const category = String(req.query.category || "").trim();
    const difficulty = String(req.query.difficulty || "Medium").trim();
    const topic = String(req.query.topic || "").trim();

    const countValue = Number.parseInt(req.query.count, 10);
    const requestedCount = Number.isFinite(countValue)
      ? Math.max(1, Math.min(countValue, 150))
      : 50;

    if (!category) {
      return res.status(400).json({
        success: false,
        message: "Category is required.",
        questions: [],
        total: 0,
      });
    }

    if (!VALID_DIFFICULTIES.includes(difficulty)) {
      return res.status(400).json({
        success: false,
        message: "Invalid difficulty.",
        questions: [],
        total: 0,
      });
    }

    const bank = await QuestionBank.findOne({
      category,
      difficulty,
    }).lean();

    if (!bank || !Array.isArray(bank.questions)) {
      return res.status(200).json({
        success: true,
        category,
        difficulty,
        topic,
        questions: [],
        total: 0,
      });
    }

    const normalizedSelectedTopic = normalizeTopic(topic);

    const isAllTopic =
      normalizedSelectedTopic === "all" ||
      normalizedSelectedTopic.startsWith("all ");

    const matchingQuestions = bank.questions.filter((q) => {
      if (
        !q ||
        typeof q.question !== "string" ||
        !q.question.trim() ||
        !q.correctAnswer ||
        !Array.isArray(q.options)
      ) {
        return false;
      }

      // Topic selected: exact topic filtering (Group D)
      if (topic) {
        if (isAllTopic) return true;

        return normalizeTopic(q.topic) === normalizedSelectedTopic;
      }

      // No topic: all existing questions (other categories)
      return true;
    });

    console.log("QUESTION BANK FILTER", {
      category,
      difficulty,
      selectedTopic: topic || "ALL QUESTIONS",
      matchedQuestions: matchingQuestions.length,
    });

    if (matchingQuestions.length === 0) {
      return res.status(200).json({
        success: true,
        category,
        difficulty,
        topic,
        questions: [],
        total: 0,
      });
    }

    const questions = shuffle(matchingQuestions).slice(
      0,
      requestedCount
    );

    return res.status(200).json({
      success: true,
      category,
      difficulty,
      topic,
      questions,
      total: matchingQuestions.length,
    });
  } catch (err) {
    console.error("Question bank get error:", err);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch questions.",
      questions: [],
      total: 0,
    });
  }
});

module.exports = router;
