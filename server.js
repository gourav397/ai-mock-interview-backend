// ============================================================
// AI INTERVIEW BACKEND — PRODUCTION SERVER
// WITH ALEX MULTI-AGENT SYSTEM + OWNER CHAT
// FIXED: shared Gemini key pool + startup diagnostics + build id ✅
// FIXED v2.1: duplicate questionBankRoutes mount removed ✅
//             CORS tightened (no wildcard *.vercel.app) ✅
//             DB connect retry logic added ✅
// ============================================================

require("dotenv").config();

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");
const supportRoutes = require("./routes/supportRoutes");
const studyNotesRoutes = require("./routes/studyNotes");
// ============================================================
// STARTUP DIAGNOSTIC — stale deploy detection + key status
// SECURITY: keys kabhi print nahi hoti, sirf count + masked preview
// ============================================================
const { envStatus, keyManager } = require("./config/geminiKeys");

// Render auto-inject karta hai: RENDER_GIT_COMMIT, RENDER_SERVICE_NAME
const APP_BUILD =
  (process.env.RENDER_GIT_COMMIT || process.env.APP_BUILD || "local-dev").slice(0, 12);

console.log("=================================");
console.log(`APP BUILD      : ${APP_BUILD}`);
console.log(`GEMINI DEBUG   : ${envStatus.summary}`);
if (envStatus.count > 0) {
  console.log(`GEMINI PREVIEW : ${envStatus.maskedKeys.join(", ")}`);
}
console.log(`GEMINI MODEL   : ${process.env.GEMINI_MODEL || "gemini-3.5-flash (default)"}`);
console.log("=================================");

console.log(
  "GEMINI DEBUG:",
  envStatus.count > 0
    ? `FOUND (${envStatus.count} keys via ${envStatus.source})`
    : "MISSING"
);

const imageEditorRoutes = require("./routes/imageEditor");
const { startBankRefreshCron } = require("./cron/refreshBanks");
const uploadRoutes = require("./routes/upload");
const connectDB = require("./config/db");
const bulkUploader = require("./utils/bulkUploader");
const classExamRoutes = require("./routes/classExam");
const pptRoutes = require("./routes/ppt");
const forgotPasswordRoutes = require("./routes/forgotPasswordRoutes");

// Existing routes
const authRoutes = require("./routes/auth");
const questionRoutes = require("./routes/questions");
const interviewRoutes = require("./routes/interview");
const adminQuestionRoutes = require("./routes/adminQuestions");
const aiInterviewRoutes = require("./routes/aiInterview");
const aiInterviewVoiceRoutes = require("./routes/aiInterviewVoice");
const resultRoutes = require("./routes/results");
const gamificationRoutes = require("./routes/gamification");
const interviewSessionRoutes = require("./routes/aiInterviewSession");
const practiceRoutes = require("./routes/practice");
const resumeRoutes = require("./routes/resume");
const adminRoutes = require("./routes/admin");
const questionBankRoutes = require("./routes/questionBankRoutes");
const subscriptionRoutes = require("./routes/subscription");

const { ownerAuth } = require("./middleware/ownerAuth");
const voiceRealtimeRoutes = require("./routes/voiceRealtimeRoutes");


const app = express();
app.set("trust proxy", 1);

// =======================
// MIDDLEWARE
// =======================

// CORS — explicit origins only. Regexes limited to your own infra.
const ALLOWED_ORIGINS = new Set([
  'https://ai-mock-interview-frontend-alpha.vercel.app',
  'http://localhost:5173',
  'http://localhost:4173',
  'http://localhost:3000',
]);

app.use(cors({
  origin: (origin, callback) => {
    // Allow same-origin/no-origin (curl, mobile apps, health checks)
    if (!origin || ALLOWED_ORIGINS.has(origin)) return callback(null, true);
    // Your own Railway deployments only (NOT all of vercel.app)
    if (/\.railway\.app$/.test(origin)) return callback(null, true);
    // Your specific vercel projects only — add more as needed:
    if (/^https:\/\/ai-mock-interview-frontend(-[a-z0-9-]+)?\.vercel\.app$/.test(origin)) {
      return callback(null, true);
    }
    return callback(new Error("Not allowed by CORS"));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'x-admin-key'],
}));

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: {
      policy: "cross-origin",
    },
  })
);
app.use(express.json({ limit: '10mb' }));


// Manual Help & Support API
app.use("/api/support", supportRoutes);
app.use("/api/study-notes", studyNotesRoutes);
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use("/api/class-exam", classExamRoutes);
app.use("/ai-interview/voice-tts", voiceRealtimeRoutes);
// =======================
// RATE LIMIT
// =======================

app.use(rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 600,
  standardHeaders: true,
  message: { success: false, message: 'Too many requests, please try again later.' }
}));

const genLimiter = rateLimit({ windowMs: 60 * 1000, max: 30 });
app.use("/api/ai-interview/generate", genLimiter);
app.use("/api/interview-session", genLimiter);

// =======================
// ENV CHECK
// =======================

console.log("=================================");
console.log("EMAIL USER :", process.env.EMAIL_USER);
console.log(process.env.EMAIL_PASS ? "EMAIL PASS FOUND" : "EMAIL PASS MISSING");
console.log(`GEMINI KEYS: ${envStatus.count > 0 ? `FOUND (${envStatus.count} keys)` : "MISSING"}`);
console.log(process.env.MONGO_URI ? "MONGO URI FOUND" : "MONGO URI MISSING");
console.log(process.env.ADMIN_KEY ? "ADMIN KEY FOUND" : "ADMIN KEY MISSING");
console.log(process.env.JWT_SECRET ? "JWT SECRET FOUND" : "JWT SECRET MISSING (required for owner auth)");
console.log("=================================");

// =======================
// ROUTES — Order matters!
// =======================
app.use("/api/auth", forgotPasswordRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/questions", questionRoutes);
app.use("/api/interview", interviewRoutes);
app.use("/api/admin/questions", adminQuestionRoutes);
app.use("/api/ai-interview", aiInterviewRoutes);
app.use("/api/ai-interview", aiInterviewVoiceRoutes);
const quizBattleRoutes = require("./routes/quizBattleRoutes");
app.use("/api/quiz-battles", quizBattleRoutes);
app.use("/api/results", resultRoutes);
app.use("/api/upload", uploadRoutes);
app.use("/api/gamification", gamificationRoutes);
app.use("/api/interview-session", interviewSessionRoutes);
app.use("/api/practice", practiceRoutes);
app.use("/api/resume", resumeRoutes);
app.use("/api/subscription", subscriptionRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/image-editor", imageEditorRoutes);
app.use("/api/question-banks", questionBankRoutes);
app.use("/api/ppt", pptRoutes);
app.get("/api/ai-status", (req, res) => res.json(keyManager.stats()));
// NOTE: duplicate "/api/question-banks" mount REMOVED — it ran every
// questionBankRoutes middleware twice per request.
app.use("/api/bank-status", questionBankRoutes);

// ============================================================
// 🤖 ALEX CHAT ROUTES — MOUNTED FIRST (BEFORE dashboard)
// ============================================================
const alexChatRoutes = require("./routes/alexChat");
app.use("/api/alex", alexChatRoutes);
console.log("💬 ALEX Chat routes ready at POST /api/alex/chat");

// ============================================================
// 🤖 ALEX AGENT ASSISTANT — UNIFIED AGENT API
// ============================================================
// OPTIONAL MODULE:
// AgentAssistantRoutes.js agar available ho to load hoga.
// File missing hone par normal ALEX chat/server crash nahi karega.
// ============================================================

try {
  const {
    createAgentAssistantRouter,
  } = require("./alex/AgentAssistantRoutes");

  const alexAssistantRouter = createAgentAssistantRouter();

  app.use(
    "/api/alex/assistant",
    ownerAuth,
    alexAssistantRouter
  );

  console.log(
    "🧠 ALEX Agent Assistant ready at /api/alex/assistant"
  );
} catch (err) {
  console.error(
    "⚠️ ALEX Agent Assistant unavailable:",
    err.message
  );
  console.log(
    "ℹ️ Normal ALEX Chat will continue at /api/alex/chat"
  );
}
// =======================
// 🚀 ALEX DASHBOARD ROUTES — Mounted AFTER chat routes
// =======================
let alexRouter = null;
(async () => {
  try {
    const { getDashboardRouter } = require("./alex/index");
    alexRouter = await getDashboardRouter();
    console.log("📊 ALEX Dashboard routes ready");
  } catch (err) {
    console.error("⚠️ ALEX route setup failed:", err.message);
  }
})();

app.use("/api/alex", (req, res, next) => {
  // Skip if already handled by chat routes
  if (req.path.startsWith("/chat")) return next();

  if (alexRouter) {
    alexRouter(req, res, next);
  } else {
    res.status(503).json({ success: false, message: "ALEX routes not yet initialized" });
  }
});

// =======================
// 👑 OWNER COMMAND ROUTES
// =======================
let ownerRouter = null;
(async () => {
  try {
    const { createOwnerRouter } = require("./routes/ownerCommands");
    ownerRouter = await createOwnerRouter();
    console.log("👑 Owner command routes ready at /api/owner");
  } catch (err) {
    console.error("⚠️ Owner route setup failed:", err.message);
  }
})();

app.use("/api/owner", (req, res, next) => {
  if (ownerRouter) {
    ownerRouter(req, res, next);
  } else {
    res.status(503).json({ success: false, message: "Owner routes not yet initialized" });
  }
});


// =======================
// 🎬 GENERATED REELS — STATIC FILES
// =======================

app.use("/reels", express.static(path.join(__dirname, "reels")));

// =======================
// HOME
// =======================

app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "AI Interview Backend Running",
    version: "2.1",
    build: APP_BUILD,
    voiceRoutes: true,
    alexSystem: true,
    ownerControl: true,
    alexChat: true,
    gemini: {
      status: envStatus.count > 0 ? "OK" : "MISSING",
      keyCount: envStatus.count, // safe — sirf number, kabhi key value nahi
      ...keyManager.stats(),     // usableNow, exhausted, invalid, totalCalls
      model: process.env.GEMINI_MODEL || "gemini-3.5-flash",
    },
    endpoints: [
      "GET /api/ai-interview/voice/test",
      "POST /api/ai-interview/voice/start",
      "POST /api/ai-interview/voice/chat",
      "GET /api/ai-interview/voice/session/:id",
      "POST /api/ai-interview/voice/end",
      "GET /api/alex/status",
      "GET /api/alex/incidents",
      "GET /api/alex/health",
      "POST /api/owner/command",
      "GET /api/owner/status",
      "GET /api/owner/history",
      "GET /api/owner/actions",
      "GET /api/owner/incidents",
      "GET /api/owner/audit",
      // 💬 ALEX Chat
      "POST /api/alex/chat              — Send message to ALEX",
      "GET /api/alex/chat/sessions      — List sessions",
      "GET /api/alex/chat/sessions/:id  — Session history",
      "DELETE /api/alex/chat/sessions/:id — Clear session",
    ]
  });
});

// =======================
// 404
// =======================

app.use((req, res) => {
  console.log(`❌ 404: ${req.method} ${req.originalUrl}`);
  res.status(404).json({
    success: false,
    message: "Route Not Found",
    path: req.originalUrl,
    method: req.method,
  });
});

// =======================
// ERROR HANDLER
// =======================

app.use((err, req, res, next) => {
  // CORS rejections arrive here as errors — handle cleanly
  if (err && err.message === "Not allowed by CORS") {
    return res.status(403).json({ success: false, message: "Origin not allowed" });
  }
  console.error('❌ Server error:', err.message);
  res.status(500).json({
    success: false,
    message: 'Internal server error',
    error: process.env.NODE_ENV === 'development' ? err.message : undefined,
  });
});

// =======================
// START SERVER — DATABASE FIRST
// =======================

const PORT = process.env.PORT || 5000;

async function startServer() {
  const MAX_DB_RETRIES = 5;
  let connected = false;

  for (let attempt = 1; attempt <= MAX_DB_RETRIES; attempt++) {
    try {
      console.log(
        `🔌 MongoDB connection attempt ${attempt}/${MAX_DB_RETRIES}...`
      );

      await connectDB();

      const mongoose = require("mongoose");

      if (mongoose.connection.readyState !== 1) {
        throw new Error("MongoDB connection is not ready");
      }

      connected = true;
      console.log("✅ MongoDB connection verified");
      break;
    } catch (err) {
      console.error(
        `❌ MongoDB attempt ${attempt}/${MAX_DB_RETRIES} failed:`,
        err.message
      );

      if (attempt < MAX_DB_RETRIES) {
        await new Promise((resolve) =>
          setTimeout(resolve, 5000 * attempt)
        );
      }
    }
  }

  if (!connected) {
    console.error(
      "❌ FATAL: MongoDB connection failed. Server will not start."
    );
    process.exitCode = 1;
    return;
  }

  const server = app.listen(PORT, () => {
    console.log(`🚀 Server Running On Port ${PORT}`);
    console.log(`🌍 Health check: http://localhost:${PORT}/`);
    console.log(`👑 Owner API:    http://localhost:${PORT}/api/owner/actions`);
    console.log(`💬 ALEX Chat:    http://localhost:${PORT}/api/alex/chat`);
    console.log("✅ MongoDB connected; API is ready.");
  });

  server.on("error", (err) => {
    console.error("❌ HTTP server error:", err.message);
    process.exitCode = 1;
  });

  try {
    startBankRefreshCron();
    console.log("✅ Question bank refresh cron started");
  } catch (err) {
    console.error("⚠️ Cron setup warning:", err.message);
  }

  try {
    const { initAlex } = require("./alex/index");
    await initAlex();
    console.log("🤖 ALEX is now running — monitoring all systems");
  } catch (err) {
    console.error("⚠️ ALEX init warning (server continues):", err.message);
  }

  try {
    const filePath = path.join(__dirname, "uploads", "questions.json");
    await bulkUploader(filePath);
    console.log("✅ Question bulk upload completed");
  } catch (err) {
    console.error("⚠️ Bulk upload warning:", err.message);
  }
}

startServer().catch((err) => {
  console.error("❌ Fatal server startup error:", err);
  process.exitCode = 1;
});