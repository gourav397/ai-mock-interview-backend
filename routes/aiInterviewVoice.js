
const express = require("express");
const router = express.Router();

const { userAuth } = require("../middleware/userAuth");
const { premiumAuth } = require("../middleware/premiumAuth");

let contextManager;

try {
  contextManager = require("../utils/interviewContextManager");
  console.log("[VOICE] Context manager loaded");
} catch (err) {
  console.error("[VOICE] Context manager load failed:", err.message);
  contextManager = null;
}

// ============================================================
// GEMINI CONFIG
// ============================================================

const API_KEYS = String(process.env.GEMINI_API_KEYS || "")
  .split(",")
  .map((key) => key.trim())
  .filter(Boolean);

const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash";

let keyIdx = 0;
const keyCooldown = API_KEYS.map(() => 0);

const KEY_COOLDOWN_MS = 30000;

console.log(
  "[VOICE GEMINI] Model:",
  MODEL,
  "| Configured keys:",
  API_KEYS.length
);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function callGemini(prompt, timeoutMs = 20000) {
  if (!API_KEYS.length) {
    throw new Error("GEMINI_API_KEYS missing");
  }

  let lastError;

  for (let attempt = 0; attempt < Math.min(API_KEYS.length, 3); attempt++) {
    const now = Date.now();
    let selected = -1;

    for (let offset = 0; offset < API_KEYS.length; offset++) {
      const index = (keyIdx + offset) % API_KEYS.length;

      if (keyCooldown[index] <= now) {
        selected = index;
        break;
      }
    }

    if (selected === -1) {
      throw lastError || new Error("All Gemini keys are cooling down");
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": API_KEYS[selected],
          },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.75,
              topP: 0.9,
              maxOutputTokens: 1200,
            },
          }),
          signal: controller.signal,
        }
      );

      if (response.ok) {
        const data = await response.json();

        const result = data?.candidates?.[0]?.content?.parts
          ?.map((part) => part.text || "")
          .join("")
          .trim();

        if (!result) throw new Error("Gemini returned an empty response");

        keyIdx = (selected + 1) % API_KEYS.length;
        return result;
      }

      const body = await response.text().catch(() => "");
      lastError = new Error(
        `Gemini HTTP ${response.status}: ${body.slice(0, 250)}`
      );

      if (response.status === 429) {
        // All keys belong to the same project: avoid pointless key rotation.
        API_KEYS.forEach((_, index) => {
          keyCooldown[index] = Date.now() + KEY_COOLDOWN_MS;
        });
        throw lastError;
      }

      if (response.status === 401 || response.status === 403) {
        keyCooldown[selected] = Date.now() + 60000;
        keyIdx = (selected + 1) % API_KEYS.length;
        continue;
      }

      if (response.status >= 500) {
        keyCooldown[selected] = Date.now() + 5000;
        keyIdx = (selected + 1) % API_KEYS.length;
        await sleep(300);
        continue;
      }

      throw lastError;
    } catch (err) {
      lastError = err;

      if (err.name === "AbortError") {
        lastError = new Error("Gemini request timed out");
        keyCooldown[selected] = Date.now() + 5000;
      }

      if (String(err.message).includes("429")) throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError || new Error("Gemini request failed");
}

// ============================================================
// TEXT / LANGUAGE
// ============================================================

function cleanText(value) {
  if (!value) return "";

  return String(value)
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/#{1,6}\s/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function normalizeText(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const HINGLISH_WORDS = new Set([
  "hai", "hain", "h", "ho", "hu", "hoon", "nahi", "nhi",
  "ni", "kya", "kyu", "kyun", "kaise", "kese", "kaisa",
  "kaisi", "tum", "tumhari", "tumhara", "tera", "teri",
  "meri", "mera", "mujhe", "muje", "mujko", "aap", "ap",
  "apka", "apki", "main", "mein", "me", "hum", "ham",
  "acha", "achha", "accha", "theek", "thik", "sahi",
  "galat", "bahut", "bohot", "thoda", "zyada", "batao",
  "btao", "bta", "bolo", "bol", "boll", "yaar", "bhai",
  "kahan", "kab", "kaun", "abhi", "aaj", "kal", "baat",
  "samajh", "samjha", "karna", "karo", "karta", "karte",
  "ker", "kr", "kru", "rha", "raha", "rhe", "rahe",
  "rhi", "rahi", "gaya", "gaye", "liya", "diya", "kiya",
  "chahiye", "pata", "kuch", "sab", "mast", "kaam",
  "sath", "apni", "apna", "haan", "han", "mat", "mere",
  "liye", "tera", "tujhe", "tuj", "tere", "toh", "to",
  "ky", "k", "se", "ko", "ka", "ki", "ke", "par",
  "ab", "fir", "phir", "nhi", "mne", "maine", "kb",
  "kya", "sun", "suno", "sunna", "bhi", "wala", "wali"
]);

function detectLanguage(message) {
  const text = String(message || "").toLowerCase();

  if (/[\u0900-\u097F]/.test(text)) return "hindi";

  const words = text.match(/[a-z]+/g) || [];
  if (!words.length) return "hinglish";

  const matches = words.filter((word) => HINGLISH_WORDS.has(word)).length;
  const ratio = matches / words.length;

  if (matches >= 2 && ratio >= 0.2) return "hinglish";
  if (matches >= 1 && words.length <= 3) return "hinglish";

  return "english";
}

function getLanguageInstruction(language) {
  if (language === "hindi") {
    return "Reply in natural Hindi using Devanagari script.";
  }

  if (language === "hinglish") {
    return [
      "Reply ONLY in natural everyday Roman Hinglish.",
      "Use the same casual Hindi-English mix as the candidate.",
      "Do not use Devanagari script.",
      "Do not switch to English unless the candidate clearly starts speaking English.",
      "Understand spelling mistakes and informal Roman Hindi."
    ].join(" ");
  }

  return "Reply in natural conversational English.";
}

function parseAIResponse(raw) {
  const cleaned = cleanText(raw);

  try {
    const parsed = JSON.parse(cleaned);

    if (parsed && typeof parsed === "object") {
      return {
        reply: typeof parsed.reply === "string" ? parsed.reply.trim() : "",
        isInterviewAnswer: parsed.isInterviewAnswer === true,
        intent: typeof parsed.intent === "string"
          ? parsed.intent
          : "casual_conversation",
      };
    }
  } catch (_) {}

  const match = cleaned.match(/\{[\s\S]*\}/);

  if (match) {
    try {
      const parsed = JSON.parse(match[0]);

      return {
        reply: typeof parsed.reply === "string" ? parsed.reply.trim() : "",
        isInterviewAnswer: parsed.isInterviewAnswer === true,
        intent: parsed.intent || "casual_conversation",
      };
    } catch (_) {}
  }

  return {
    reply: cleaned,
    isInterviewAnswer: false,
    intent: "casual_conversation",
  };
}

// ============================================================
// LOCAL CONVERSATION
// ============================================================

function getLocalReply(message, language) {
  const text = normalizeText(message);

  const choose = (items) =>
    items[Math.floor(Math.random() * items.length)];

  const makeReply = (reply, intent = "casual_conversation") => ({
    reply,
    intent,
    isInterviewAnswer: false,
  });

  if (
    /\b(meri language|mere language|my language|hinglish|hindi me|hindi mein|meri tarah|english mat|angrezi mat)\b/.test(text)
  ) {
    return makeReply(
      "Bilkul! Ab se main tumhari tarah simple Roman Hinglish mein hi baat karunga. English ya Hindi script mein switch nahi karunga jab tak tum khud na kaho.",
      "language_preference"
    );
  }

  if (
    /\b(baat kb ki|kab baat ki|mne baat|maine baat|abhi baat nahi|abhi to baat)\b/.test(text)
  ) {
    return makeReply(
      "Sahi keh rahe ho. Abhi tumne baat shuru hi ki hai. Mujhe aise nahi kehna chahiye tha. Batao, kya baat karni hai?",
      "correction"
    );
  }

  if (
    /\b(kya bol|kya boll|kya keh|kya kah|kya bak|kya baat kar)\b/.test(text)
  ) {
    return makeReply(
      "Mera matlab tha ki main tumhari baat dhyan se samajhna chahta hoon. Agar meri baat ajeeb lagi toh sorry. Tum batao, kya kehna chahte ho?",
      "clarification"
    );
  }

  const capabilityPatterns = [
    /what can you do/,
    /what can you help/,
    /how can you help/,
    /tum mere liye kya/,
    /mere liye kya/,
    /tum kya kar/,
    /aap kya kar/,
    /kya kar sakte/,
    /kya kar shakte/,
    /kya ker sakte/,
    /kya kya kar/,
    /kya help kar/,
    /kaise help kar/,
    /kya sikha sakte/
  ];

  if (capabilityPatterns.some((pattern) => pattern.test(text))) {
    return makeReply(
      "Main Alex hoon, tumhara AI interview coach. Main HR aur technical interview practice karwa sakta hoon, tumhare answers evaluate kar sakta hoon, mistakes samjha sakta hoon aur difficult topics simple language mein explain kar sakta hoon. Tum mujhse normal conversation bhi kar sakte ho. Batao, kya try karein?",
      "question_about_alex"
    );
  }

  if (
    /^(hi|hii|hiii|hello|helo|hlo|hey|heyy|namaste|namaskar)( alex)?$/.test(text) ||
    /^(hi|hello|hey|hlo) alex$/.test(text)
  ) {
    return makeReply(
      choose([
        "Hey! Main yahin hoon. Batao, kya chal raha hai?",
        "Hello! Kaise ho? Aaj kis baare mein baat karein?",
        "Arey hello! Batao, kya help chahiye?",
        "Hey! Bolo, main sun raha hoon."
      ])
    );
  }

  if (/\b(kaise ho|kese ho|kaisa hai|kaisi ho|how are you|how r u)\b/.test(text)) {
    return makeReply(
      choose([
        "Main badhiya hoon! Tum batao, kaise ho?",
        "Sab mast! Tum sunao, preparation kaisi chal rahi hai?",
        "Main theek hoon. Tumhara din kaisa ja raha hai?"
      ])
    );
  }

  if (/\b(kya kar rahe|kya kar rhe|kya kar rhi|what are you doing)\b/.test(text)) {
    return makeReply(
      "Main yahin hoon, tumhari baat sun raha hoon. Batao, kya chal raha hai?"
    );
  }

  if (/\b(repeat|dobara|phir se|fir se|samajh nahi|samajh nhi|fir batao|phir batao)\b/.test(text)) {
    return makeReply(
      "Bilkul! Main dobara samjha deta hoon. Kaunsi baat repeat karni hai?",
      "repeat_request"
    );
  }

  if (/\b(thank you|thanks|thanku|shukriya|dhanyawad)\b/.test(text)) {
    return makeReply("Arey, welcome! Batao, ab aage kya karein?");
  }

  if (/^(ok|okay|okey|theek|theek hai|thik hai|haan|han|yes|accha|acha|achha|hmm|hmmm|hm|sahi|bilkul)$/.test(text)) {
    return makeReply(
      choose([
        "Achha! Batao, aage kya baat karein?",
        "Theek hai! Main sun raha hoon.",
        "Haan, bolo. Main tumhari baat samajh raha hoon.",
        "Bilkul! Aage batao."
      ])
    );
  }

  if (/\b(nervous|dar lag|ghabra|tension|confident nahi|confidence nahi)\b/.test(text)) {
    return makeReply(
      "Koi baat nahi, nervous hona normal hai. Hum aaram se practice karenge. Main tumhe judge nahi karunga. Ek-ek step lekar confidence improve karenge."
    );
  }

  if (/\b(samajh nahi aa|samajh nhi aa|confuse|confused|pata nahi|kuch samajh nahi)\b/.test(text)) {
    return makeReply(
      "Koi baat nahi! Main simple language mein samjhaunga. Tum batao kis part mein confusion ho rahi hai?",
      "explanation_request"
    );
  }

  if (language === "hindi") {
    return makeReply("हाँ, मैं सुन रहा हूँ। अपनी बात थोड़ा और बताइए, मैं मदद करता हूँ।");
  }

  if (language === "hinglish") {
    return makeReply("Haan, main sun raha hoon. Thoda aur batao, main tumhari help karta hoon.");
  }

  return makeReply("I'm listening. Tell me a little more so I can understand and help you.");
}

function getFallback(language) {
  if (language === "hindi") {
    return "अभी AI सेवा उपलब्ध नहीं है, लेकिन मैं यहाँ हूँ। बताइए, मैं कैसे मदद कर सकता हूँ?";
  }

  if (language === "hinglish") {
    return "Abhi AI service temporarily available nahi hai, lekin main yahin hoon. Batao, main kaise help kar sakta hoon?";
  }

  return "The AI service is temporarily unavailable, but I'm here. How can I help you?";
}

// ============================================================
// SESSION HELPERS
// ============================================================

function getAuthenticatedUserId(req) {
  const id = req.user?.userId || req.user?.id;
  return id ? String(id) : null;
}

function sessionBelongsToUser(session, userId) {
  if (!session || !userId) return false;

  const sessionUserId =
    session.userId ??
    session.user?._id ??
    session.user?.id;

  return sessionUserId != null && String(sessionUserId) === String(userId);
}

function getOwnedSession(sessionId, userId) {
  if (!contextManager || !sessionId) return null;

  const session = contextManager.getSession(sessionId);
  return sessionBelongsToUser(session, userId) ? session : null;
}

function addMessage(sessionId, role, message) {
  if (!message || !contextManager) return;

  contextManager.addMessage(
    sessionId,
    role,
    String(message).slice(0, 5000)
  );
}

// ============================================================
// HEALTH CHECK
// ============================================================

router.get("/voice/test", (req, res) => {
  res.json({
    success: true,
    message: "Alex voice router working",
    contextManagerLoaded: Boolean(contextManager),
    model: MODEL,
    configuredKeys: API_KEYS.length,
  });
});

// ============================================================
// START
// ============================================================

router.post("/voice/start", userAuth, premiumAuth, async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Valid user identity required.",
      });
    }

    if (!contextManager) {
      return res.status(500).json({
        success: false,
        message: "Interview context manager unavailable.",
      });
    }

    const {
      jobRole,
      difficulty = "Medium",
      techStack = "",
      experience = "Fresher",
    } = req.body || {};

    if (typeof jobRole !== "string" || !jobRole.trim()) {
      return res.status(400).json({
        success: false,
        message: "Job role required.",
      });
    }

    let safeJobRole = jobRole.trim().slice(0, 200);

    if (/^(conversation|converstation|undefined|null|general)$/i.test(safeJobRole)) {
      safeJobRole = "General Interview";
    }

    const safeDifficulty = ["Easy", "Medium", "Hard"].includes(difficulty)
      ? difficulty
      : "Medium";

    const safeTechStack = typeof techStack === "string"
      ? techStack.trim().slice(0, 500)
      : "";

    const safeExperience = typeof experience === "string"
      ? experience.trim().slice(0, 100)
      : "Fresher";

    const session = contextManager.createSession(
      userId,
      safeJobRole,
      safeDifficulty,
      safeTechStack,
      safeExperience
    );

    // Only candidate messages count. Alex replies never count.
session.userMessageCount = 0;

    // Roman Hinglish is the initial default for this voice session.
    session.currentLanguage = "hinglish";

    let greeting =
      `Hey! Main Alex hoon, tumhara interview coach. ` +
      `Chalo ${safeDifficulty} level ka ${safeJobRole} interview shuru karte hain. ` +
      `Sabse pehle apne baare mein thoda batao.`;

    addMessage(session.id, "assistant", greeting);

    return res.json({
      success: true,
      sessionId: session.id,
      message: greeting,
      context: {
        jobRole: safeJobRole,
        difficulty: safeDifficulty,
        techStack: safeTechStack,
        experience: safeExperience,
      },
    });
  } catch (error) {
    console.error("[VOICE START] Error:", error);

    return res.status(500).json({
      success: false,
      message: "Could not start the voice interview.",
    });
  }
});

// ============================================================
// CHAT
// ============================================================

router.post("/voice/chat", userAuth, premiumAuth, async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Valid user identity required.",
      });
    }

    if (!contextManager) {
      return res.status(500).json({
        success: false,
        message: "Interview context manager unavailable.",
      });
    }

    const { sessionId, message, emotion, isFinal } = req.body || {};

    if (!sessionId) {
      return res.status(400).json({
        success: false,
        message: "Session ID required.",
      });
    }

    const session = getOwnedSession(sessionId, userId);

    if (!session) {
      return res.status(404).json({
        success: false,
        message: "Interview session not found.",
      });
    }

    if (session.isComplete) {
      return res.status(400).json({
        success: false,
        message: "Interview session has already ended.",
      });
    }

    if (message != null && typeof message !== "string") {
      return res.status(400).json({
        success: false,
        message: "Message must be text.",
      });
    }

    const userMessage = String(message || "").trim().slice(0, 5000);

    if (isFinal === false || !userMessage) {
      return res.json({ success: true, type: "interim" });
    }

    // Count only final messages sent by the candidate.
session.userMessageCount = Number(session.userMessageCount || 0) + 1;

const userMessageCount = session.userMessageCount;
const USER_MESSAGE_LIMIT = 10;

    const detectedLanguage = detectLanguage(userMessage);

    // Update language whenever a clear language is detected.
    // Short English greetings do not overwrite the Hinglish default.
    if (detectedLanguage === "hindi" || detectedLanguage === "hinglish") {
      session.currentLanguage = detectedLanguage;
    } else if (!session.currentLanguage) {
      session.currentLanguage = "hinglish";
    }

    const targetLanguage = session.currentLanguage || "hinglish";

    console.log(
      "[VOICE CHAT] Language:",
      targetLanguage,
      "| Message:",
      userMessage
    );

    addMessage(sessionId, "user", userMessage);

    const local = getLocalReply(userMessage, targetLanguage);

    const directIntents = [
      "question_about_alex",
      "repeat_request",
      "explanation_request",
      "language_preference",
      "correction",
      "clarification"
    ];

    const normalizedMessage = normalizeText(userMessage);

    const isSimpleConversation =
      /^(hi|hii|hiii|hello|helo|hlo|hey|heyy|namaste|namaskar)( alex)?$/.test(normalizedMessage) ||
      /^(ok|okay|okey|theek|theek hai|thik hai|haan|han|yes|accha|acha|achha|hmm|hmmm|hm|sahi|bilkul)$/.test(normalizedMessage) ||
      /\b(thank you|thanks|thanku|shukriya|dhanyawad)\b/.test(normalizedMessage) ||
      /\b(kaise ho|kese ho|kaisa hai|kaisi ho|how are you|how r u)\b/.test(normalizedMessage) ||
      /\b(kya kar rahe|kya kar rhe|what are you doing)\b/.test(normalizedMessage);

    let aiResult;
    let usedLocalFallback = false;

    if (directIntents.includes(local.intent) || isSimpleConversation) {
      aiResult = local;
      usedLocalFallback = true;
    } else {
      const ctx = contextManager.getContextPrompt(sessionId);
      const recentHistory = ctx?.recentHistory || "No previous conversation.";

      const emotionMap = {
        happy: "The candidate sounds happy. Respond warmly and naturally.",
        surprised: "The candidate sounds surprised or curious.",
        fearful: "The candidate may be nervous. Be patient and encouraging.",
        sad: "The candidate may need encouragement. Be supportive.",
        angry: "The candidate may be frustrated. Stay calm and respectful.",
        disgusted: "The candidate sounds displeased. Respond calmly.",
        neutral: "The candidate sounds neutral.",
      };

      const emotionHint = emotionMap[emotion] || "";

      const prompt = `
You are Alex, a natural, intelligent, emotionally aware AI interview coach.

PERSONALITY:
- Understand meaning, not just exact words.
- Understand informal Hindi, Roman Hinglish, spelling mistakes and speech recognition mistakes.
- Talk naturally, like a helpful human conversation partner.
- Be warm, respectful, patient and context-aware.
- Do not repeat the same opening sentence.
- If you misunderstood something, acknowledge and correct it.
- Answer what the candidate actually asked.

LANGUAGE:
${getLanguageInstruction(targetLanguage)}

EMOTION:
${emotionHint}

CANDIDATE DETAILS:
Job role: ${ctx?.jobRole || session.jobRole}
Tech stack: ${ctx?.techStack || session.techStack || "General"}
Experience: ${ctx?.experience || session.experience || "Fresher"}
Difficulty: ${session.difficulty}
Interview answer count: ${session.questionNumber || 0}

CONVERSATION HISTORY:
${recentHistory}

LATEST CANDIDATE MESSAGE:
${userMessage}

RULES:
- Answer casual conversation naturally.
- Answer questions about Alex directly.
- Do not force every message into an interview answer.
- Count an answer only when the candidate genuinely answers an interview question.
- Do not count greetings, casual conversation or questions as interview answers.
- If the candidate gives an interview answer, provide concise useful feedback and one relevant follow-up.
- Never claim an action you did not perform.
- Use 1 to 5 short sentences.
- Do not use Markdown.
- Follow the required language and script strictly.

Return ONLY valid JSON:
{
  "reply": "Natural response",
  "isInterviewAnswer": false,
  "intent": "casual_conversation"
}

Valid intents:
casual_conversation, question_about_alex, technical_problem,
candidate_question, interview_answer, explanation_request,
example_request, repeat_request, skip_request,
unrelated_conversation, unclear_message
`;

      try {
        const rawResponse = await callGemini(prompt, 20000);
        aiResult = parseAIResponse(rawResponse);

        if (!aiResult.reply) {
          throw new Error("Gemini returned empty reply");
        }
      } catch (err) {
        console.error("[VOICE CHAT] Gemini error:", err.message);

        usedLocalFallback = true;

        aiResult = {
          reply: local.reply || getFallback(targetLanguage),
          isInterviewAnswer: false,
          intent: local.intent || "casual_conversation",
        };
      }
    }

    const finalReply = cleanText(aiResult.reply);

    if (!finalReply) {
      return res.status(502).json({
        success: false,
        message: "Alex could not generate a response.",
      });
    }

    if (aiResult.isInterviewAnswer === true) {
      session.questionNumber = Number(session.questionNumber || 0) + 1;
    }

    if (
      aiResult.isInterviewAnswer === true &&
      typeof contextManager.getNextDifficulty === "function"
    ) {
      session.difficulty = contextManager.getNextDifficulty(sessionId);
    }

    addMessage(sessionId, "assistant", finalReply);

    console.log(
      "[VOICE CHAT] Intent:",
      aiResult.intent,
      "| Interview answer:",
      aiResult.isInterviewAnswer,
      "| Local:",
      usedLocalFallback,
      "| Question:",
      session.questionNumber
    );

    if (userMessageCount >= USER_MESSAGE_LIMIT) {
      const feedback = contextManager.endSession(sessionId);

      return res.json({
  success: true,
  type: "feedback",
  message: finalReply,
  feedback,
  questionNumber: session.questionNumber,
  userMessageCount,
  userMessageLimit: USER_MESSAGE_LIMIT,
  sessionComplete: true,
  sessionId,
});
    }

    return res.json({
  success: true,
  type: "response",
  message: finalReply,
  intent: aiResult.intent,
  questionNumber: session.questionNumber,
  userMessageCount,
  userMessageLimit: USER_MESSAGE_LIMIT,
  difficulty: session.difficulty,
  sessionComplete: false,
});
  } catch (error) {
    console.error("[VOICE CHAT] Error:", error);

    return res.status(500).json({
      success: false,
      message: "Could not process the interview response.",
    });
  }
});

// ============================================================
// GET SESSION
// ============================================================

router.get(
  "/voice/session/:sessionId",
  userAuth,
  premiumAuth,
  async (req, res) => {
    try {
      const userId = getAuthenticatedUserId(req);

      if (!userId) {
        return res.status(401).json({
          success: false,
          message: "Valid user identity required.",
        });
      }

      const session = getOwnedSession(req.params.sessionId, userId);

      if (!session) {
        return res.status(404).json({
          success: false,
          message: "Interview session not found.",
        });
      }

      return res.json({
        success: true,
        session: {
          id: session.id,
          jobRole: session.jobRole,
          techStack: session.techStack,
          experience: session.experience,
          difficulty: session.difficulty,
          questionNumber: session.questionNumber,
          isComplete: session.isComplete,
          currentLanguage: session.currentLanguage,
          messages: session.messages || [],
        },
      });
    } catch (error) {
      console.error("[VOICE SESSION] Error:", error);

      return res.status(500).json({
        success: false,
        message: "Could not load interview session.",
      });
    }
  }
);

// ============================================================
// END
// ============================================================

router.post("/voice/end", userAuth, premiumAuth, async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);
    const { sessionId } = req.body || {};

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Valid user identity required.",
      });
    }

    if (!sessionId) {
      return res.status(400).json({
        success: false,
        message: "Session ID required.",
      });
    }

    const session = getOwnedSession(sessionId, userId);

    if (!session) {
      return res.status(404).json({
        success: false,
        message: "Interview session not found.",
      });
    }

    const feedback = contextManager.endSession(sessionId);

    if (!feedback) {
      return res.status(400).json({
        success: false,
        message: "Interview session could not be ended.",
      });
    }

    return res.json({
      success: true,
      feedback,
      sessionId,
    });
  } catch (error) {
    console.error("[VOICE END] Error:", error);

    return res.status(500).json({
      success: false,
      message: "Could not end interview.",
    });
  }
});

module.exports = router;
