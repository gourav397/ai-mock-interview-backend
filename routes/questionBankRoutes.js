// routes/questionBankRoutes.js
// QuestionBank API — banks + system status. कोई लाइव AI जनरेशन नहीं।

const express = require("express");
const router = express.Router();
const QuestionBank = require("../models/QuestionBank");
const { keyManager } = require("../config/geminiKeys");

// ------------------------------------------------------------
// GET /api/question-banks/status  (या /api/bank-status नीचे माउंट है)
// → banks की स्थिति + Gemini कीज़ की स्थिति एक जगह
// ------------------------------------------------------------
router.get("/status", async (req, res) => {
  try {
    const banks = await QuestionBank.find({}, "category difficulty questions updatedAt").lean();

    const perDifficulty = { Easy: 0, Medium: 0, Hard: 0 };
    const categoryList = [];
    let totalQuestions = 0;

    const seenCat = new Set();
    for (const b of banks) {
      const count = Array.isArray(b.questions) ? b.questions.length : 0;
      totalQuestions += count;
      if (perDifficulty[b.difficulty] !== undefined) perDifficulty[b.difficulty] += 1;
      if (!seenCat.has(b.category)) {
        seenCat.add(b.category);
        categoryList.push({
          category: b.category,
          counts: { Easy: 0, Medium: 0, Hard: 0 },
          total: 0,
        });
      }
      const c = categoryList.find((x) => x.category === b.category);
      c.counts[b.difficulty] = count;
      c.total += count;
    }

    res.json({
      gemini: keyManager.stats(),   // कीज़ की वैल्यूज़ कभी नहीं जातीं — केवल काउंट्स
      totalBanks: banks.length,
      totalQuestions,
      banksWithQuestions: perDifficulty,
      categories: categoryList,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /api/question-banks/overview → [{ category, difficulty, count }]
router.get("/overview", async (req, res) => {
  try {
    const banks = await QuestionBank.find({}, "category difficulty questions").lean();
    res.json(banks.map((b) => ({
      category: b.category,
      difficulty: b.difficulty,
      count: Array.isArray(b.questions) ? b.questions.length : 0,
    })));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});


// GET /api/question-banks/get?category=Haryana%20GK&difficulty=Easy&topic=Bhiwani&count=50
router.get("/get", async (req, res) => {
  try {
    const {
      category,
      difficulty = "Medium",
      topic = "All Haryana GK",
      count = 50,
    } = req.query;

    if (!category) {
      return res.status(400).json({
        message: "category required",
        questions: [],
        total: 0,
      });
    }
    console.log("TOPIC FILTER TEST:", {
  category,
  difficulty,
  topic,
});

    const bank = await QuestionBank.findOne({
      category,
      difficulty,
    }).lean();

    if (!bank || !Array.isArray(bank.questions)) {
      return res.status(404).json({
        message: `${category} (${difficulty}) mein questions nahi mile`,
        questions: [],
        total: 0,
      });
    }

    let qs = [...bank.questions];

    // Haryana GK: exact topic filtering
    if (
      String(category).trim().toLowerCase() === "haryana gk" &&
      String(topic).trim().toLowerCase() !== "all haryana gk"
    ) {
      qs = qs.filter(
        (q) =>
          String(q.topic || "").trim().toLowerCase() ===
          String(topic).trim().toLowerCase()
      );
    }

    // Doosre topic ke questions kabhi mix nahi honge
    if (qs.length === 0) {
      return res.status(200).json({
        message: `Selected topic "${topic}" mein questions available nahi hain`,
        questions: [],
        total: 0,
      });
    }

    // Randomize filtered questions
    for (let i = qs.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [qs[i], qs[j]] = [qs[j], qs[i]];
    }

    const requestedCount = Math.max(1, Number(count) || 50);

    return res.json({
      questions: qs.slice(0, requestedCount),
      total: qs.length,
    });

  } catch (err) {
    console.error("Question bank get error:", err);

    return res.status(500).json({
      message: err.message,
      questions: [],
      total: 0,
    });
  }
});


module.exports = router;