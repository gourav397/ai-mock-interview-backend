
require("dotenv").config();

const mongoose = require("mongoose");
const { generateBank, isQuotaExhausted } = require("../utils/aiGenerator");
const { withGenLock } = require("../utils/genLock");
const QuestionBank = require("../models/QuestionBank");

const CATEGORIES = [
  "Indian History",
  "Indian Polity",
  "Geography",
  "Science",
  "Computer",
  "Python",
  "Cyber Security",
  "AI & Machine Learning",

  "SSC",
  "UPSC",
  "Railway",
  "Banking",
  "Defence",

  "General Hindi",
  "Haryana History",
  "Haryana Geography",
  "Haryana Polity",
  "Haryana Economy",
  "Haryana Culture & Heritage",
  "Haryana Environment",
  "Haryana Literature",
  "English",

  "HPSC", "HPPSC", "UPPSC", "BPSC", "RPSC", "MPPSC", "PPSC",
  "UKPSC", "JPSC", "CGPSC",

  "HTET", "UPTET", "REET", "KVS", "NVS", "DSSSB",
  "Super TET", "Army Public School (AWES)",

  "Haryana Police", "Delhi Police", "UP Police",
  "Rajasthan Police", "Punjab Police", "Bihar Police",
  "CRPF", "BSF", "CISF", "ITBP", "SSB",

  "LIC AAO", "LIC ADO", "NIACL AO", "EPFO", "ESIC",
  "FCI", "India Post GDS", "ISRO", "DRDO", "BARC",
  "RRB ALP", "CUET", "CSIR NET", "UGC NET", "SET",
  "NIELIT", "AAI", "FSSAI", "IB ACIO",
  "Delhi Subordinate Services", "State Cooperative Exams"
];

// Group D aur Class 11/12 intentionally excluded.
const DIFFICULTIES = ["Easy", "Medium", "Hard"];

const ADD_PER_RUN = parseInt(process.env.ADD_PER_RUN || "16", 10);
const GAP_MS = parseInt(process.env.GAP_MS || "30000", 10);

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function qKey(q) {
  return (q.question || "")
    .split(" / ")[0]
    .trim()
    .toLowerCase();
}

// Har eligible bank ka current question count nikalo.
async function getLowestQuestionBanks() {
  const counts = await QuestionBank.aggregate([
    {
      $match: {
        category: { $in: CATEGORIES },
        difficulty: { $in: DIFFICULTIES }
      }
    },
    {
      $project: {
        category: 1,
        difficulty: 1,
        questionCount: {
          $size: { $ifNull: ["$questions", []] }
        }
      }
    }
  ]);

  const countMap = new Map();

  for (const bank of counts) {
    countMap.set(
      `${bank.category}|||${bank.difficulty}`,
      bank.questionCount
    );
  }

  const banks = [];

  for (const category of CATEGORIES) {
    for (const difficulty of DIFFICULTIES) {
      const key = `${category}|||${difficulty}`;

      banks.push({
        category,
        difficulty,
        count: countMap.get(key) || 0
      });
    }
  }

  // Sabse kam questions wale bank pehle.
  banks.sort((a, b) =>
    a.count - b.count ||
    CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category) ||
    DIFFICULTIES.indexOf(a.difficulty) - DIFFICULTIES.indexOf(b.difficulty)
  );

  return banks;
}

async function addQuestions(category, difficulty) {
  console.log("\n==============================");
  console.log(`📚 ${category} - ${difficulty}`);
  console.log("==============================");

  const bank = await QuestionBank.findOne({ category, difficulty });
  const oldQuestions = bank?.questions || [];

  console.log(`📦 Existing: ${oldQuestions.length}`);
  console.log(`🌱 Generating ${ADD_PER_RUN} new questions...`);

  let fresh = [];

  try {
    fresh = await withGenLock(() =>
      generateBank(category, difficulty, ADD_PER_RUN)
    );
  } catch (e) {
    console.log(`❌ Generation failed: ${e.message}`);
    return oldQuestions.length;
  }

  if (!Array.isArray(fresh) || fresh.length === 0) {
    console.log(`⚠️ ${category} - ${difficulty}: koi new question nahi mila`);
    return oldQuestions.length;
  }

  const existingKeys = new Set(oldQuestions.map(qKey));

  const uniqueFresh = fresh.filter(q => {
    const key = qKey(q);

    if (!key || existingKeys.has(key)) return false;

    existingKeys.add(key);
    return true;
  });

  console.log(`🆕 Unique new: ${uniqueFresh.length}`);

  if (uniqueFresh.length === 0) {
    console.log("⚠️ Sab generated questions duplicate the");
    return oldQuestions.length;
  }

  // Sirf naye questions append honge; purane questions delete nahi honge.
  // $push existing array ko replace karne ke bajay append karta hai.
  const updatedBank = await QuestionBank.findOneAndUpdate(
    { category, difficulty },
    {
      $push: { questions: { $each: uniqueFresh } },
      $set: { updatedAt: new Date() }
    },
    { upsert: true, new: true }
  );

  const total = updatedBank.questions.length;

  console.log(`✅ SAVED: ${category} - ${difficulty} → ${total} total`);

  return total;
}

async function main() {
  console.log("🚀 START: Lowest-question banks first");

  await mongoose.connect(process.env.MONGO_URI);
  console.log("✅ MongoDB connected");

  try {
    const banks = await getLowestQuestionBanks();

    console.log(`📊 Total eligible banks: ${banks.length}`);
    console.log("\n🏆 FIRST 15 LOWEST-COUNT BANKS:");

    banks.slice(0, 15).forEach((bank, index) => {
      console.log(
        `${index + 1}. ${bank.category} - ${bank.difficulty}: ${bank.count} questions`
      );
    });

    for (let i = 0; i < banks.length; i++) {
      if (isQuotaExhausted()) {
        console.log("🚫 Daily Gemini quota exhausted. Stopping.");
        break;
      }

      const bank = banks[i];

      console.log(
        `\n📍 Priority ${i + 1}/${banks.length} | Starting count: ${bank.count}`
      );

      await addQuestions(bank.category, bank.difficulty);

      if (isQuotaExhausted()) {
        console.log("🚫 Daily Gemini quota exhausted. Stopping.");
        break;
      }

      if (i < banks.length - 1) {
        console.log(`⏳ ${GAP_MS / 1000}s wait...`);
        await sleep(GAP_MS);
      }
    }

    console.log("\n=================================");
    console.log("🎉 ALL DONE");
    console.log("=================================");
  } catch (e) {
    console.log("❌ MAIN ERROR:", e);
  } finally {
    await mongoose.disconnect();
    console.log("🔌 MongoDB disconnected");
  }
}

main();
