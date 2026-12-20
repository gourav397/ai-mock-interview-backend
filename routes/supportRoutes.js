"use strict";

const express = require("express");
const multer = require("multer");
const path = require("path");
const fs = require("fs");

const SupportTicket = require("../models/SupportTicket");
const { userAuth } = require("../middleware/userAuth");
const { ownerAuth } = require("../middleware/ownerAuth");
const router = express.Router();

// Screenshot upload directory
const uploadDir = path.join(
  __dirname,
  "../uploads/support"
);

if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

// Allowed screenshot types
const allowedMimeTypes = [
  "image/jpeg",
  "image/png",
  "image/webp",
];

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },

  filename: (req, file, cb) => {
    const uniqueName =
      `${Date.now()}-${Math.round(Math.random() * 1e9)}` +
      path.extname(file.originalname).toLowerCase();

    cb(null, uniqueName);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024,
  },
  fileFilter: (req, file, cb) => {
    if (!allowedMimeTypes.includes(file.mimetype)) {
      return cb(
        new Error("Only JPG, PNG and WEBP screenshots are allowed.")
      );
    }

    cb(null, true);
  },
});

// Get authenticated user ID
const getUserId = (req) =>
  req.user?._id || req.user?.id || req.user?.userId;
    // ===============================
// AUTHENTICATED SCREENSHOT ACCESS
// ===============================
router.get("/tickets/:id/screenshot", userAuth, async (req, res) => {
  try {
    const userId = getUserId(req);
    const isAdmin = ["owner", "admin"].includes(
      String(req.user?.role || "").toLowerCase()
    );

    if (!userId && !isAdmin) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    if (!/^[0-9a-fA-F]{24}$/.test(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid ticket ID.",
      });
    }

    const ticket = await SupportTicket.findById(req.params.id).lean();

    if (!ticket) {
      return res.status(404).json({
        success: false,
        message: "Support ticket not found.",
      });
    }

    if (!isAdmin && String(ticket.user) !== String(userId)) {
      return res.status(403).json({
        success: false,
        message: "You cannot access this screenshot.",
      });
    }

    if (!ticket.screenshot?.url) {
      return res.status(404).json({
        success: false,
        message: "Screenshot not found.",
      });
    }

    const filename = path.basename(ticket.screenshot.url);
    const filePath = path.resolve(uploadDir, filename);

    if (
      path.dirname(filePath) !== path.resolve(uploadDir) ||
      !fs.existsSync(filePath)
    ) {
      return res.status(404).json({
        success: false,
        message: "Screenshot file not found.",
      });
    }

    const extension = path.extname(filename).toLowerCase();

    const contentTypes = {
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".png": "image/png",
      ".webp": "image/webp",
    };

    if (!contentTypes[extension]) {
      return res.status(400).json({
        success: false,
        message: "Unsupported screenshot format.",
      });
    }

    res.set({
      "Content-Type": contentTypes[extension],
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });

    return res.sendFile(filePath);
  } catch (error) {
    console.error("Protected screenshot error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load screenshot.",
    });
  }
});

// Delete uploaded file if ticket creation fails
const deleteUploadedFile = (file) => {
  if (!file?.path) return;

  fs.unlink(file.path, () => {});
};

// ===============================
// STUDENT: SUBMIT SUPPORT TICKET
// ===============================
router.post(
  "/submit",
  userAuth,
  upload.single("screenshot"),
  async (req, res) => {
    try {
      const userId = getUserId(req);

      if (!userId) {
        deleteUploadedFile(req.file);
        return res.status(401).json({
          success: false,
          message: "User authentication required.",
        });
      }

      const { category, subject, message } = req.body;

      const allowedCategories = [
        "Login & Account",
        "Subscription & Payment",
        "Practice Test",
        "AI Interview",
        "Quiz Battle",
        "Resume Upload",
        "Technical Issue",
        "Other",
      ];

      if (!allowedCategories.includes(category)) {
        deleteUploadedFile(req.file);
        return res.status(400).json({
          success: false,
          message: "Invalid support category.",
        });
      }

      if (
        typeof subject !== "string" ||
        !subject.trim() ||
        subject.trim().length > 150
      ) {
        deleteUploadedFile(req.file);
        return res.status(400).json({
          success: false,
          message: "Enter a valid subject (maximum 150 characters).",
        });
      }

      if (
        typeof message !== "string" ||
        !message.trim() ||
        message.trim().length > 5000
      ) {
        deleteUploadedFile(req.file);
        return res.status(400).json({
          success: false,
          message: "Enter a valid problem description.",
        });
      }

      const ticket = await SupportTicket.create({
        user: userId,
        category,
        subject: subject.trim(),
        message: message.trim(),

        screenshot: req.file
          ? {
              url: `/uploads/support/${req.file.filename}`,
              publicId: null,
            }
          : undefined,
      });

      return res.status(201).json({
        success: true,
        message: "Your support request has been submitted.",
        ticket,
      });
    } catch (error) {
      deleteUploadedFile(req.file);

      console.error("Support submission error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to submit support request.",
      });
    }
  }
);

// ===============================
// STUDENT: GET OWN TICKETS
// ===============================
router.get("/my-tickets", userAuth, async (req, res) => {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "User authentication required.",
      });
    }

    const tickets = await SupportTicket.find({
      user: userId,
    })
      .sort({ createdAt: -1 })
      .lean();

    return res.json({
      success: true,
      tickets,
    });
  } catch (error) {
    console.error("My support tickets error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load support requests.",
    });
  }
});

// ===============================
// STUDENT: GET ONE OWN TICKET
// ===============================
router.get("/my-tickets/:id", userAuth, async (req, res) => {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "User authentication required.",
      });
    }

    if (!/^[0-9a-fA-F]{24}$/.test(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid ticket ID.",
      });
    }

    const ticket = await SupportTicket.findOne({
      _id: req.params.id,
      user: userId,
    }).lean();

    if (!ticket) {
      return res.status(404).json({
        success: false,
        message: "Support request not found.",
      });
    }

    return res.json({
      success: true,
      ticket,
    });
  } catch (error) {
    console.error("Support ticket detail error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load support request.",
    });
  }
});

// ===============================
// ADMIN: GET ALL SUPPORT TICKETS
// ===============================
router.get("/admin/all", userAuth, ownerAuth, async (req, res) => {
  try {
    const tickets = await SupportTicket.find()
      .populate("user", "name email")
      .sort({ createdAt: -1 })
      .lean();

    return res.json({
      success: true,
      tickets,
    });
  } catch (error) {
    console.error("Admin support tickets error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load support tickets.",
    });
  }
});

// ===============================
// ADMIN: UPDATE TICKET STATUS / REPLY
// ===============================
router.patch(
  "/admin/:id",
  userAuth,
  ownerAuth,
  async (req, res) => {
    try {
      if (!/^[0-9a-fA-F]{24}$/.test(req.params.id)) {
        return res.status(400).json({
          success: false,
          message: "Invalid ticket ID.",
        });
      }

      const { status, adminReply } = req.body;

      const allowedStatuses = [
        "pending",
        "in_progress",
        "resolved",
      ];

      const updates = {};

      if (status !== undefined) {
        if (!allowedStatuses.includes(status)) {
          return res.status(400).json({
            success: false,
            message: "Invalid ticket status.",
          });
        }

        updates.status = status;
        updates.resolvedAt =
          status === "resolved" ? new Date() : null;
      }

      if (adminReply !== undefined) {
        if (
          typeof adminReply !== "string" ||
          adminReply.length > 5000
        ) {
          return res.status(400).json({
            success: false,
            message: "Invalid admin reply.",
          });
        }

        updates.adminReply = adminReply.trim();
      }

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({
          success: false,
          message: "No valid update provided.",
        });
      }

      const ticket = await SupportTicket.findByIdAndUpdate(
        req.params.id,
        { $set: updates },
        {
          new: true,
          runValidators: true,
        }
      ).populate("user", "name email");

      if (!ticket) {
        return res.status(404).json({
          success: false,
          message: "Support ticket not found.",
        });
      }

      return res.json({
        success: true,
        message: "Support ticket updated successfully.",
        ticket,
      });
    } catch (error) {
      console.error("Support ticket update error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to update support ticket.",
      });
    }
  }
);

// Multer error handling
router.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    return res.status(400).json({
      success: false,
      message:
        error.code === "LIMIT_FILE_SIZE"
          ? "Screenshot must be 5 MB or smaller."
          : error.message,
    });
  }

  if (error) {
    return res.status(400).json({
      success: false,
      message: error.message || "File upload failed.",
    });
  }

  next();
});

module.exports = router;