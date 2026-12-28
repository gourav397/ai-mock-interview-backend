const express = require("express");
const router = express.Router();

const { userAuth } = require("../middleware/userAuth");
const { premiumAuth } = require("../middleware/premiumAuth");

const REALTIME_MODEL = "gpt-realtime-2.1";

router.post("/token", userAuth, premiumAuth, async (req, res) => {
  try {
    const apiKey = process.env.OPENAI_API_KEY;

    if (!apiKey) {
      return res.status(500).json({
        success: false,
        message: "OPENAI_API_KEY backend mein configured nahi hai.",
      });
    }

    const session = {
      type: "realtime",
      model: REALTIME_MODEL,
      output_modalities: ["audio"],
      audio: {
        output: {
          voice: "marin",
        },
      },
      instructions: [
        "You are Alex, a natural and friendly Indian conversational voice.",
        "Speak the exact text supplied by the application.",
        "Use natural Hindi, Hinglish and English pronunciation.",
        "Sound warm, expressive, clear and human-like.",
        "Adapt delivery to the emotion and meaning of the supplied text.",
        "Use natural conversational pacing without unnecessary pauses.",
        "Do not add information, words, greetings or explanations.",
        "Do not translate or rewrite the supplied text.",
        "Only speak the supplied text.",
      ].join(" "),
    };

    const response = await fetch(
      "https://api.openai.com/v1/realtime/client_secrets",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          session,
          expires_after: {
            anchor: "created_at",
            seconds: 600,
          },
        }),
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error("[ALEX REALTIME TOKEN]", data);

      return res.status(response.status).json({
        success: false,
        message:
          data.error?.message || "Realtime token generate nahi hua.",
      });
    }

    res.set("Cache-Control", "no-store");

    return res.json({
      success: true,
      value: data.value,
      expires_at: data.expires_at,
    });
  } catch (error) {
    console.error("[ALEX REALTIME ERROR]", error);

    return res.status(500).json({
      success: false,
      message: "Realtime voice connection initialize nahi ho paya.",
    });
  }
});

module.exports = router;