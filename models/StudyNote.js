
"use strict";

const mongoose = require("mongoose");

// Notes ke individual sections
const sectionSchema = new mongoose.Schema({
  heading: {
    type: String,
    required: true,
    trim: true,
    maxlength: 200
  },
  content: {
    type: String,
    required: true
  },
  order: {
    type: Number,
    default: 0
  }
}, { _id: true });

// Important facts
const factSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    trim: true
  },
  detail: {
    type: String,
    required: true
  }
}, { _id: true });

// PYQ questions
const pyqSchema = new mongoose.Schema({
  question: {
    type: String,
    required: true
  },
  options: {
    type: [String],
    default: []
  },
  correctAnswer: {
    type: String,
    required: true
  },
  explanation: {
    type: String,
    default: ""
  },
  exam: {
    type: String,
    default: ""
  },
  year: {
    type: Number,
    min: 1900,
    max: 2100,
    default: null
  },
  date: {
    type: String,
    default: ""
  },
  shift: {
    type: String,
    default: ""
  },
  source: {
    type: String,
    default: ""
  },
  verified: {
    type: Boolean,
    default: false
  }
}, { _id: true });

// Main Notes Model
const studyNoteSchema = new mongoose.Schema({
  examCategory: {
    type: String,
    default: "Group D",
    required: true,
    index: true
  },

  subject: {
    type: String,
    required: true,
    enum: [
      "Haryana GK",
      "General Knowledge",
      "Reasoning",
      "Mathematics",
      "General Science",
      "Current Affairs"
    ],
    index: true
  },

  topic: {
    type: String,
    required: true,
    trim: true,
    index: true
  },

  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 200
  },

  description: {
    type: String,
    default: "",
    maxlength: 2000
  },

  language: {
    type: String,
    enum: ["Hindi", "English", "Bilingual"],
    default: "Bilingual"
  },

  sections: {
    type: [sectionSchema],
    default: []
  },

  importantFacts: {
    type: [factSchema],
    default: []
  },

  formulas: {
    type: [String],
    default: []
  },

  pyqs: {
    type: [pyqSchema],
    default: []
  },

  revisionNotes: {
    type: String,
    default: ""
  },

  estimatedReadingMinutes: {
    type: Number,
    default: 10,
    min: 1
  },

  isPublished: {
    type: Boolean,
    default: false,
    index: true
  },

  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null
  }
}, {
  timestamps: true
});

// Same exam + subject + topic + title + language = one notes document
studyNoteSchema.index(
  {
    examCategory: 1,
    subject: 1,
    topic: 1,
    title: 1,
    language: 1
  },
  { unique: true }
);

module.exports = mongoose.model("StudyNote", studyNoteSchema);
