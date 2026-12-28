
// scripts/finalizeGroupDTopics.js
// Group D: topic classification + shortage generation
// Existing questions are never deleted or replaced.
// Run: node scripts/finalizeGroupDTopics.js
// Resume: run the same command again.

require("dotenv").config();

const mongoose = require("mongoose");
const fs = require("fs");
const path = require("path");

const QuestionBank = require("../models/QuestionBank");
const {
  generateBank,
  isQuotaExhausted,
} = require("../utils/aiGenerator");

const TARGET_PER_DIFFICULTY = 200;
const BATCH_SIZE = 8;
const DIFFICULTIES = ["Easy", "Medium", "Hard"];

const CONFIG = {
  "Haryana GK": {
    "Ambala": /\bambala\b/i,
    "Bhiwani": /\bbhiwani\b/i,
    "Charkhi Dadri": /charkhi\s*dadri/i,
    "Faridabad": /\bfaridabad\b/i,
    "Fatehabad": /\bfatehabad\b/i,
    "Gurugram": /gurugram|gurgaon/i,
    "Hisar": /\bhisar\b/i,
    "Jhajjar": /\bjhajjar\b/i,
    "Jind": /\bjind\b/i,
    "Kaithal": /\bkaithal\b/i,
    "Karnal": /\bkarnal\b/i,
    "Kurukshetra": /kurukshetra/i,
    "Mahendragarh": /mahendragarh|n<\/?span>/i,
    "Nuh": /\bnuh\b|\bmewat\b/i,
    "Palwal": /\bpalwal\b/i,
    "Panchkula": /\bpanchkula\b/i,
    "Panipat": /\bpanipat\b/i,
    "Rewari": /\brewari\b/i,
    "Rohtak": /\brohtak\b/i,
    "Sirsa": /\bsirsa\b/i,
    "Sonipat": /sonipat|sonepat/i,
    "Yamunanagar": /yamunanagar/i,
    "History": /history|historical|dynasty|kingdom|battle|freedom movement|राजवंश|इतिहास|युद्ध|आंदोलन/i,
    "Geography": /geography|river|lake|dam|canal|soil|climate|mountain|geographical|नदी|झील|बांध|नहर|मिट्टी|जलवायु/i,
    "Culture": /culture|festival|folk dance|folk song|fair|tradition|custom|लोक नृत्य|लोकगीत|त्योहार|संस्कृति|मेला/i,
    "Polity": /polity|governor|chief minister|vidhan sabha|legislative|assembly|high court|राज्यपाल|मुख्यमंत्री|विधानसभा|उच्च न्यायालय/i,
    "Economy": /economy|economic|gdp|budget|income|industry|per capita|अर्थव्यवस्था|बजट|आय|उद्योग/i,
    "Agriculture": /agriculture|agricultural|crop|irrigation|farmer|wheat|rice|cotton|कृषि|फसल|सिंचाई|किसान|गेहूं|धान/i,
    "Sports": /sport|sports|player|athlete|medal|tournament|खेल|खिलाड़ी|पदक|प्रतियोगिता/i,
    "Education": /education|university|college|school|literacy|शिक्षा|विश्वविद्यालय|साक्षरता/i,
    "Industry": /industry|industrial|factory|manufacturing|उद्योग|कारखाना/i,
    "Environment": /environment|wildlife|sanctuary|national park|forest|pollution|wetland|पर्यावरण|वन्यजीव|अभयारण्य|राष्ट्रीय उद्यान|प्रदूषण/i,
    "Literature": /literature|author|writer|poet|book|साहित्य|लेखक|कवि|पुस्तक/i,
    "General Haryana GK": /./,
  },

  "General Knowledge": {
    "Indian History": /history|historical|ancient|medieval|modern india|dynasty|empire|freedom struggle|इतिहास|प्राचीन|मध्यकालीन|स्वतंत्रता संग्राम/i,
    "Indian Geography": /geography|river|mountain|plateau|climate|soil|lake|dam|नदी|पर्वत|पठार|जलवायु/i,
    "Indian Polity": /polity|parliament|president|prime minister|governor|chief minister|lok sabha|rajya sabha|संविधान|संसद|राष्ट्रपति|प्रधानमंत्री|राज्यपाल/i,
    "Constitution": /constitution|constitutional|fundamental rights|directive principles|संविधान|मौलिक अधिकार|नीति निदेशक/i,
    "Indian Economy": /economy|economic|gdp|inflation|banking|budget|finance|अर्थव्यवस्था|मुद्रास्फीति|बजट/i,
    "Art and Culture": /art|culture|dance|music|festival|painting|architecture|कला|संस्कृति|नृत्य|संगीत|त्योहार/i,
    "Books and Authors": /book|author|writer|novel|poet|पुस्तक|लेखक|कवि|उपन्यास/i,
    "Awards and Honours": /award|honour|prize|medal|पुरस्कार|सम्मान|पदक/i,
    "Sports": /sport|sports|player|tournament|olympic|world cup|खेल|खिलाड़ी|ओलंपिक/i,
    "Important Days": /important day|observed on|celebrated on|दिवस|किस दिन मनाया/i,
    "Science and Technology": /science|technology|invention|discovery|space|satellite|scientist|विज्ञान|तकनीक|आविष्कार|उपग्रह/i,
    "Organizations": /organization|organisation|headquarters|united nations|unesco|who\b|संस्था|मुख्यालय/i,
    "General Awareness": /./,
  },

  "Current Affairs": {
    "National Current Affairs": /india|indian|national|देश|भारत|राष्ट्रीय/i,
    "International Current Affairs": /international|world|global|foreign|विश्व|अंतरराष्ट्रीय/i,
    "Government Schemes": /scheme|yojana|mission|government initiative|योजना|मिशन/i,
    "Appointments": /appointed|appointment|chairman|president of|chief|नियुक्त|अध्यक्ष/i,
    "Awards": /award|prize|honour|पुरस्कार|सम्मान/i,
    "Sports": /sport|sports|tournament|championship|olympic|खेल|प्रतियोगिता/i,
    "Summits and Conferences": /summit|conference|meeting|सम्मेलन|शिखर बैठक/i,
    "Economy and Banking": /economy|economic|bank|rbi|repo rate|budget|अर्थव्यवस्था|बैंक|बजट/i,
    "Science and Technology": /science|technology|space|satellite|mission|विज्ञान|तकनीक|अंतरिक्ष/i,
    "Haryana Current Affairs": /haryana|हरियाणा/i,
    "Reports and Indexes": /report|index|ranking|survey|सूचकांक|रिपोर्ट|सर्वेक्षण/i,
    "General Current Affairs": /./,
  },

  "Reasoning": {
  "Analogy": /analogy|similarity|सादृश्य|समानता/i,
  "Classification": /classification|odd one out|असंगत|वर्गीकरण/i,
  "Number Series": /number series|missing number in series|संख्या श्रृंखला/i,
  "Alphabet Series": /alphabet series|letter series|अक्षर श्रृंखला/i,
  "Coding and Decoding": /coding|decoding|code language|कोडिंग|डिकोडिंग/i,
  "Blood Relations": /blood relation|family relation|रक्त संबंध/i,
  "Direction and Distance": /direction|distance|north|south|east|west|दिशा|दूरी/i,
  "Order and Ranking": /ranking|order|position|rank|क्रम|रैंक|स्थान/i,
  "Alphabet Test": /alphabet test|letter position|dictionary order|अक्षर परीक्षण/i,
  "Number and Letter Arrangement": /number arrangement|letter arrangement|arrangement of letters|अक्षर व्यवस्था/i,
  "Mathematical Operations": /mathematical operation|mathematical symbol|operator interchange|गणितीय संक्रिया/i,
  "Venn Diagrams": /venn diagram|वेन आरेख/i,
  "Syllogism": /syllogism|all statements|some statements|logical deduction|न्यायवाक्य/i,
  "Statement and Conclusion": /statement.*conclusion|conclusion.*statement|कथन.*निष्कर्ष/i,
  "Statement and Assumption": /statement.*assumption|assumption.*statement|कथन.*मान्यता/i,
  "Seating Arrangement": /seating arrangement|sitting arrangement|बैठक व्यवस्था/i,
  "Puzzle Test": /puzzle|floor based|box based puzzle|पहेली/i,
  "Clock": /clock|घड़ी|कितने बजे/i,
  "Calendar": /calendar|leap year|कैलेंडर|अधिवर्ष/i,
  "Mirror Image": /mirror image|दर्पण प्रतिबिंब/i,
  "Water Image": /water image|जल प्रतिबिंब/i,
  "Paper Folding and Cutting": /paper folding|paper cutting|folding and cutting/i,
  "Embedded Figures": /embedded figure|hidden figure|अंतर्निहित आकृति/i,
  "Figure Counting": /figure counting|count the triangles|count the squares|आकृति गिनना/i,
  "Missing Number": /missing number|find the missing|खोई हुई संख्या/i,
  "Non-Verbal Reasoning": /non verbal|non-verbal|figure pattern|चित्रात्मक तर्क/i,
},

  "Mathematics": {
    "Number System": /number system|natural number|integer|prime number|संख्या पद्धति|पूर्णांक|अभाज्य संख्या/i,
    "Simplification": /simplification|सरलीकरण/i,
    "LCM and HCF": /\blcm\b|\bhcf\b|least common multiple|highest common factor|लघुत्तम समापवर्त्य|महत्तम समापवर्तक/i,
    "Fractions and Decimals": /fraction|decimal|भिन्न|दशमलव/i,
    "Ratio and Proportion": /ratio|proportion|अनुपात|समानुपात/i,
    "Percentage": /percentage|percent|प्रतिशत/i,
    "Average": /average|औसत/i,
    "Profit and Loss": /profit|loss|लाभ|हानि/i,
    "Discount": /discount|छूट/i,
    "Simple and Compound Interest": /simple interest|compound interest|चक्रवृद्धि ब्याज|साधारण ब्याज/i,
    "Time and Work": /time and work|काम और समय|कार्य और समय/i,
    "Speed Time and Distance": /speed|distance|train|boat|stream|चाल|दूरी|रेलगाड़ी|नाव/i,
    "Mixture and Alligation": /mixture|alligation|मिश्रण/i,
    "Partnership": /partnership|साझेदारी/i,
    "Mensuration": /mensuration|area|perimeter|volume|surface area|क्षेत्रफल|परिमाप|आयतन/i,
    "Algebra": /algebra|equation|बीजगणित|समीकरण/i,
    "Geometry": /geometry|triangle|circle|rectangle|angle|ज्यामिति|त्रिभुज|वृत्त|कोण/i,
    "Data Interpretation": /data interpretation|table|bar graph|pie chart|आंकड़ा|तालिका|ग्राफ/i,
    "General Mathematics": /./,
  },

   "General Science": {
    "Physics": /physics|भौतिकी/i,
    "Units and Measurements": /unit of measurement|si unit|fundamental unit|derived unit|dimensional formula|measuring instrument|vernier|screw gauge|least count|मात्रक|मापन/i,
    "Motion and Force": /newton.?s law|inertia|momentum|friction|gravitation|gravity|acceleration|velocity|buoyancy|upthrust|pressure|centripetal|बल|जड़त्व|संवेग|घर्षण|गुरुत्व|त्वरण|दाब|उत्प्लावन/i,
    "Work Energy and Power": /work done|kinetic energy|potential energy|mechanical energy|power of a machine|conservation of energy|कार्य ऊर्जा|गतिज ऊर्जा|स्थितिज ऊर्जा|शक्ति/i,
    "Heat and Temperature": /temperature|boiling point|melting point|specific heat|latent heat|thermal expansion|conduction|convection|radiation of heat|तापमान|क्वथनांक|गलनांक|ऊष्मा/i,
    "Light": /reflection of light|refraction of light|dispersion|scattering of light|spectrum|lens|mirror|prism|rainbow|परावर्तन|अपवर्तन|प्रकीर्णन|लेंस|दर्पण|इंद्रधनुष/i,
    "Sound": /sound wave|frequency of sound|wavelength of sound|ultrasonic|infrasonic|echo|sonar|ध्वनि तरंग|आवृत्ति|प्रतिध्वनि/i,
    "Electricity and Magnetism": /electric current|electric circuit|resistance|ohm.?s law|electric power|electric charge|electromagnet|magnetic field|magnetic force|generator|motor|विद्युत धारा|प्रतिरोध|ओम का नियम|चुंबकीय क्षेत्र|विद्युत चुंबक/i,
    "Chemistry": /chemistry|रसायन विज्ञान/i,
    "Atoms and Molecules": /atom|molecule|atomic number|mass number|isotope|isobar|valency|electron|proton|neutron|परमाणु|अणु|परमाणु क्रमांक|समस्थानिक|संयोजकता/i,
    "Elements and Compounds": /element|compound|mixture|metalloid|periodic table|periodic classification|तत्व|यौगिक|मिश्रण|आवर्त सारणी/i,
    "Acids Bases and Salts": /acid|alkali|base|ph value|neutralisation|indicator|litmus|अम्ल|क्षार|लवण|उदासीनीकरण/i,
    "Metals and Non-Metals": /metal|non.?metal|corrosion|rusting|alloy|ore|धातु|अधातु|मिश्रधातु|संक्षारण/i,
    "Chemical Reactions": /chemical reaction|oxidation|reduction|oxidation state|catalyst|combination reaction|decomposition reaction|displacement reaction|chemical equation|रासायनिक अभिक्रिया|ऑक्सीकरण|अपचयन|उत्प्रेरक/i,
    "Biology": /biology|जीव विज्ञान/i,
    "Human Body": /human body|digestive system|respiratory system|circulatory system|nervous system|excretory system|heart|kidney|liver|brain|मानव शरीर|पाचन तंत्र|श्वसन तंत्र|रक्त परिसंचरण|हृदय|गुर्दा|मस्तिष्क/i,
    "Nutrition": /nutrition|nutrient|vitamin|protein|carbohydrate|fat|mineral deficiency|balanced diet|पोषण|विटामिन|प्रोटीन|कार्बोहाइड्रेट|संतुलित आहार/i,
    "Diseases and Prevention": /disease|virus|bacteria|infection|vaccine|vaccination|pathogen|deficiency disease|रोग|विषाणु|जीवाणु|संक्रमण|टीका|वैक्सीन/i,
    "Plant Biology": /photosynthesis|transpiration|pollination|plant tissue|plant hormone|stomata|chlorophyll|पादप|प्रकाश संश्लेषण|वाष्पोत्सर्जन|परागण|हरितलवक/i,
    "Animal Biology": /animal|mammal|reptile|amphibian|insect|vertebrate|invertebrate|प्राणी|स्तनधारी|सरीसृप|उभयचर|कशेरुकी/i,
    "Cell Biology": /cell|tissue|nucleus|mitochondria|chromosome|dna|rna|cell membrane|कोशिका|ऊतक|केंद्रक|गुणसूत्र/i,
    "Environment and Ecology": /environment|ecosystem|ecology|biodiversity|pollution|greenhouse|global warming|ozone layer|biomagnification|eutrophication|wetland|ramsar|food chain|पर्यावरण|पारिस्थितिकी|जैव विविधता|प्रदूषण|वैश्विक तापन|ओजोन/i,
  },

  "General Hindi": {
    "वर्ण और वर्णमाला": /वर्णमाला|स्वर|व्यंजन|वर्ण/i,
    "संज्ञा और सर्वनाम": /संज्ञा|सर्वनाम/i,
    "विशेषण और क्रिया": /विशेषण|क्रिया|क्रिया विशेषण/i,
    "लिंग और वचन": /लिंग|वचन/i,
    "कारक और काल": /कारक|काल/i,
    "संधि": /संधि/i,
    "समास": /समास/i,
    "उपसर्ग और प्रत्यय": /उपसर्ग|प्रत्यय/i,
    "पर्यायवाची और विलोम": /पर्यायवाची|विलोम/i,
    "तत्सम और तद्भव": /तत्सम|तद्भव/i,
    "मुहावरे और लोकोक्तियाँ": /मुहावरा|मुहावरे|लोकोक्ति|लोकोक्तियां/i,
    "वाक्य शुद्धि": /वाक्य शुद्धि|वाक्य सुधार|शुद्ध वाक्य|अशुद्ध वाक्य/i,
    "वर्तनी": /वर्तनी|शुद्ध वर्तनी|अशुद्ध वर्तनी/i,
    "अनेक शब्दों के लिए एक शब्द": /अनेक शब्दों|एक शब्द/i,
    "अनेकार्थी शब्द": /अनेकार्थी/i,
    "अलंकार": /अलंकार/i,
    "General Hindi": /./,
  },

  "English": {
    "Parts of Speech": /parts of speech|noun|pronoun|adjective|adverb|preposition|conjunction|interjection/i,
    "Tenses": /\btenses?\b|\bpast tense\b|\bpresent tense\b|\bfuture tense\b/i,
    "Articles": /\barticles?\b|\ba or an\b|\bthe\b/i,
    "Prepositions": /\bpreposition\b|\bin\b|\bon\b|\bat\b/i,
    "Subject Verb Agreement": /subject.?verb agreement|correct verb/i,
    "Voice": /active voice|passive voice/i,
    "Narration": /direct speech|indirect speech|narration/i,
    "Error Detection": /error detection|spot the error|find the error/i,
    "Fill in the Blanks": /fill in the blank|fill in the blanks/i,
    "Synonyms and Antonyms": /synonym|antonym/i,
    "One Word Substitution": /one word substitution/i,
    "Idioms and Phrases": /idiom|phrase/i,
    "Spelling": /correct spelling|incorrect spelling|misspelled|spelling/i,
    "Sentence Improvement": /sentence improvement|improve the sentence/i,
    "Reading Comprehension": /passage|comprehension|according to the passage/i,
    "General English": /./,
  },
};

function normalize(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/<[^>]*>/g, " ")
    .replace(/[^a-z0-9\u0900-\u097f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function questionText(q) {
  return normalize(q.question);
}

function questionKey(q) {
  return normalize(q.question).split(" / ")[0];
}

const GENERAL_SCIENCE_RULES = [
  ["Environment and Ecology", /environment|ecosystem|ecology|biodiversity|pollution|greenhouse|global warming|ozone layer|biomagnification|eutrophication|wetland|ramsar|food chain|पर्यावरण|पारिस्थितिकी|जैव विविधता|प्रदूषण|वैश्विक तापन|ओजोन/i],
  ["Units and Measurements", /unit of measurement|si unit|fundamental unit|derived unit|dimensional formula|measuring instrument|vernier|screw gauge|least count|मात्रक|मापन/i],
  ["Work Energy and Power", /work done|kinetic energy|potential energy|mechanical energy|power of a machine|conservation of energy|कार्य ऊर्जा|गतिज ऊर्जा|स्थितिज ऊर्जा|शक्ति/i],
  ["Heat and Temperature", /temperature|boiling point|melting point|specific heat|latent heat|thermal expansion|conduction|convection|radiation of heat|तापमान|क्वथनांक|गलनांक|ऊष्मा/i],
  ["Electricity and Magnetism", /electric current|electric circuit|resistance|ohm.?s law|electric power|electric charge|electromagnet|magnetic field|magnetic force|generator|motor|विद्युत धारा|प्रतिरोध|ओम का नियम|चुंबकीय क्षेत्र/i],
  ["Motion and Force", /newton.?s law|inertia|momentum|friction|gravitation|gravity|acceleration|velocity|buoyancy|upthrust|centripetal|जड़त्व|संवेग|घर्षण|गुरुत्व|त्वरण|उत्प्लावन/i],
  ["Light", /reflection of light|refraction of light|dispersion|scattering of light|spectrum|lens|mirror|prism|rainbow|परावर्तन|अपवर्तन|प्रकीर्णन|लेंस|दर्पण/i],
  ["Sound", /sound wave|frequency of sound|wavelength of sound|ultrasonic|infrasonic|echo|sonar|ध्वनि तरंग|प्रतिध्वनि/i],
  ["Acids Bases and Salts", /acid|alkali|base|ph value|neutralisation|indicator|litmus|अम्ल|क्षार|लवण|उदासीनीकरण/i],
  ["Atoms and Molecules", /atom|molecule|atomic number|mass number|isotope|isobar|valency|electron|proton|neutron|परमाणु|अणु|समस्थानिक|संयोजकता/i],
  ["Metals and Non-Metals", /metal|non.?metal|corrosion|rusting|alloy|ore|धातु|अधातु|मिश्रधातु|संक्षारण/i],
  ["Chemical Reactions", /chemical reaction|oxidation|reduction|oxidation state|catalyst|combination reaction|decomposition reaction|displacement reaction|chemical equation|रासायनिक अभिक्रिया|ऑक्सीकरण|अपचयन|उत्प्रेरक/i],
  ["Elements and Compounds", /element|compound|mixture|metalloid|periodic table|periodic classification|तत्व|यौगिक|मिश्रण|आवर्त सारणी/i],
  ["Human Body", /human body|digestive system|respiratory system|circulatory system|nervous system|excretory system|heart|kidney|liver|brain|मानव शरीर|पाचन तंत्र|श्वसन तंत्र|हृदय|गुर्दा|मस्तिष्क/i],
  ["Nutrition", /nutrition|nutrient|vitamin|protein|carbohydrate|balanced diet|पोषण|विटामिन|प्रोटीन|कार्बोहाइड्रेट|संतुलित आहार/i],
  ["Diseases and Prevention", /disease|virus|bacteria|infection|vaccine|vaccination|pathogen|deficiency disease|रोग|विषाणु|जीवाणु|संक्रमण|टीका/i],
  ["Plant Biology", /photosynthesis|transpiration|pollination|plant tissue|plant hormone|stomata|chlorophyll|प्रकाश संश्लेषण|वाष्पोत्सर्जन|परागण|हरितलवक/i],
  ["Animal Biology", /mammal|reptile|amphibian|insect|vertebrate|invertebrate|स्तनधारी|सरीसृप|उभयचर|कशेरुकी/i],
  ["Cell Biology", /cell|tissue|nucleus|mitochondria|chromosome|dna|rna|cell membrane|कोशिका|ऊतक|केंद्रक|गुणसूत्र/i],
  ["Physics", /physics|physical quantity|भौतिकी/i],
  ["Chemistry", /chemistry|रसायन विज्ञान/i],
  ["Biology", /biology|जीव विज्ञान/i],
];

function classifyQuestion(category, q) {
  const topicRules = CONFIG[category];
  const validTopics = Object.keys(topicRules);
  const existingTopic = String(q.topic || "").trim();

  if (validTopics.includes(existingTopic)) {
    return existingTopic;
  }

  const text = questionText(q);

  if (category === "General Science") {
    for (const [topic, regex] of GENERAL_SCIENCE_RULES) {
      if (regex.test(text)) return topic;
    }

    return "Needs Review";
  }

  for (const [topic, regex] of Object.entries(topicRules)) {
    if (regex.test(text)) return topic;
  }

return "Needs Review";}
function isValidQuestion(q) {
  if (!q || typeof q.question !== "string" || !q.question.trim()) return false;
  if (!Array.isArray(q.options) || q.options.length !== 4) return false;

  const optionTexts = q.options.map(o =>
    typeof o === "string" ? o.trim() : String(o?.text || "").trim()
  );

  if (optionTexts.some(x => !x)) return false;
  if (new Set(optionTexts.map(normalize)).size !== 4) return false;

  const correct = normalize(q.correctAnswer);
  return optionTexts.some(option => normalize(option) === correct);
}

async function saveTopicChanges(bank, changes) {
  if (!changes.length) return;

  const setFields = {};
  for (const item of changes) {
    setFields[`questions.${item.index}.topic`] = item.topic;
  }

  await QuestionBank.updateOne(
    { _id: bank._id },
    { $set: setFields }
  );
}

async function addQuestions(bank, questions, topic, difficulty, knownKeys) {
  const accepted = [];

  for (const q of questions || []) {
    if (!isValidQuestion(q)) continue;

    const key = questionKey(q);
    if (!key || knownKeys.has(key)) continue;

    knownKeys.add(key);

    accepted.push({
      ...q,
      topic,
      difficulty,
    });
  }

  if (accepted.length) {
    await QuestionBank.updateOne(
      { _id: bank._id },
      {
        $push: { questions: { $each: accepted } },
        $set: { updatedAt: new Date(), lastRefreshAt: new Date() },
      }
    );

    bank.questions.push(...accepted);
  }

  return accepted.length;
}

async function main() {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI .env file mein nahi mila.");
  }

  await mongoose.connect(process.env.MONGO_URI);
  console.log("MongoDB connected.");

// Process ONLY Group D subjects.
const categories = [
  "Haryana GK",
  "General Knowledge",
  "Current Affairs",
  "Reasoning",
  "Mathematics",
  "General Science",
];
 const banks = await QuestionBank.find({
    category: { $in: categories },
    difficulty: { $in: DIFFICULTIES },
  });

  const bankMap = new Map(
    banks.map(bank => [`${bank.category}|${bank.difficulty}`, bank])
  );

  const missingBanks = [];

  for (const category of categories) {
    for (const difficulty of DIFFICULTIES) {
      if (!bankMap.has(`${category}|${difficulty}`)) {
        missingBanks.push(`${category} - ${difficulty}`);
      }
    }
  }

  if (missingBanks.length) {
    console.log("Missing QuestionBank documents:");
    console.table(missingBanks.map(name => ({ Bank: name })));
    throw new Error("Required banks missing. No generation started.");
  }

  // Create a full backup before changing any question.
  const backupDir = path.join(__dirname, "..", "backups");
  fs.mkdirSync(backupDir, { recursive: true });

  const backupFile = path.join(
    backupDir,
    `group-d-topics-${new Date().toISOString().replace(/[:.]/g, "-")}.json`
  );

  fs.writeFileSync(
    backupFile,
    JSON.stringify(banks.map(b => b.toObject()), null, 2),
    "utf8"
  );

  console.log("Backup saved:", backupFile);

  // Classify existing questions and save only the topic field.
  const counts = {};

  for (const category of categories) {
    for (const difficulty of DIFFICULTIES) {
      const bank = bankMap.get(`${category}|${difficulty}`);
      const changes = [];

      for (let i = 0; i < bank.questions.length; i++) {
        const q = bank.questions[i];
        const topic = classifyQuestion(category, q);

        if (q.topic !== topic) {
          changes.push({ index: i, topic });
          q.topic = topic;
        }

        const key = `${category}|${difficulty}|${topic}`;
        counts[key] = (counts[key] || 0) + 1;
      }

      await saveTopicChanges(bank, changes);

      console.log(
        `Classified ${category} / ${difficulty}: ${bank.questions.length} questions`
      );
    }
  }

  
  // Generate questions by prioritizing the LOWEST topic count.
  // After every batch, all topic counts are checked again.

  let totalAdded = 0;
  let stopForQuota = false;

  const tasks = [];
  const knownKeysMap = new Map();

  // Prepare every category, topic and difficulty.
  for (const category of categories) {
for (const topic of Object.keys(CONFIG[category]).filter(
  topic => topic !== "Needs Review"
)) {
        for (const difficulty of DIFFICULTIES) {
        const bank = bankMap.get(`${category}|${difficulty}`);
        const key = `${category}|${difficulty}|${topic}`;

        const currentCount = bank.questions.filter(
          q => q.topic === topic
        ).length;

        const bankKey = `${category}|${difficulty}`;

        if (!knownKeysMap.has(bankKey)) {
          knownKeysMap.set(
            bankKey,
            new Set(bank.questions.map(questionKey).filter(Boolean))
          );
        }

        tasks.push({
          category,
          topic,
          difficulty,
          bank,
          key,
          currentCount,
          emptyRounds: 0,
          knownKeys: knownKeysMap.get(bankKey),
        });
      }
    }
  }

  console.log(`\nTotal topic tasks: ${tasks.length}`);
  console.log("Priority: Lowest question count first.");

  while (true) {
    // Only incomplete tasks that have not failed 3 times.
    const pendingTasks = tasks
      .filter(task =>
        task.currentCount < TARGET_PER_DIFFICULTY &&
        task.emptyRounds < 3
      )
      .sort((a, b) => {
        // Lowest question count gets first priority.
        if (a.currentCount !== b.currentCount) {
          return a.currentCount - b.currentCount;
        }

        // Tie-breaker: larger shortage first.
        const shortageA = TARGET_PER_DIFFICULTY - a.currentCount;
        const shortageB = TARGET_PER_DIFFICULTY - b.currentCount;

        return shortageB - shortageA;
      });

    if (pendingTasks.length === 0) {
      break;
    }

    if (
      typeof isQuotaExhausted === "function" &&
      isQuotaExhausted()
    ) {
      stopForQuota = true;
      console.log("\nGemini quota exhausted. Stopping generation.");
      break;
    }

    // Select the task with the lowest current question count.
    const task = pendingTasks[0];

   const missing = Math.max(
  0,
  TARGET_PER_DIFFICULTY - task.currentCount
);

if (missing === 0) {
  console.log(
    `⏭️ SKIPPED: ${task.category} | ${task.topic} | ${task.difficulty} already has 50 questions`
  );
  continue;
}

const requestSize = Math.min(BATCH_SIZE, missing);

console.log(
  `\n[LOWEST PRIORITY] ${task.category} | ${task.topic} | ${task.difficulty}`
);

console.log(
  `Current: ${task.currentCount}/${TARGET_PER_DIFFICULTY} | Request: ${requestSize}`
);

try {
  const generated = await generateBank(
    `${task.category} - ${task.topic}`,
    task.difficulty,
    requestSize
  );

  const limitedGenerated = (generated || []).slice(0, missing);

  const added = await addQuestions(
    task.bank,
    limitedGenerated,
    task.topic,
    task.difficulty,
    task.knownKeys
  );
      task.currentCount += added;
      totalAdded += added;

      counts[task.key] = task.currentCount;

      if (added > 0) {
        task.emptyRounds = 0;

        console.log(
          `Added ${added} | New count: ${task.currentCount}/${TARGET_PER_DIFFICULTY}`
        );
      } else {
        task.emptyRounds++;

        console.log(
          `No new valid questions. Attempt ${task.emptyRounds}/3`
        );
      }
    } catch (error) {
      task.emptyRounds++;

      console.error(
        `Generation error (${task.category} / ${task.topic} / ${task.difficulty}):`,
        error.message
      );

      if (
        typeof isQuotaExhausted === "function" &&
        isQuotaExhausted()
      ) {
        stopForQuota = true;
        console.log("\nGemini quota exhausted. Stopping generation.");
        break;
      }
    }
  }

  console.log("\n========== GENERATION SUMMARY ==========");
  console.log("New questions added:", totalAdded);
  console.log(
    "Topics still pending:",
    tasks.filter(task => task.currentCount < TARGET_PER_DIFFICULTY).length
  );


  // Final verification from the database.
  const finalBanks = await QuestionBank.find({
    category: { $in: categories },
    difficulty: { $in: DIFFICULTIES },
  }).lean();

  const report = [];

  for (const category of categories) {
for (const topic of Object.keys(CONFIG[category]).filter(
  topic => topic !== "Needs Review"
)) {
        for (const difficulty of DIFFICULTIES) {
        const bank = finalBanks.find(
          b => b.category === category && b.difficulty === difficulty
        );

        const count = (bank?.questions || []).filter(
          q => q.topic === topic
        ).length;

        report.push({
          Category: category,
          Topic: topic,
          Difficulty: difficulty,
          Questions: count,
          Status: count >= TARGET_PER_DIFFICULTY ? "Complete" : "Pending",
        });
      }
    }
  }

  const reportFile = path.join(
    backupDir,
    `group-d-topic-report-${new Date().toISOString().replace(/[:.]/g, "-")}.json`
  );

  fs.writeFileSync(reportFile, JSON.stringify(report, null, 2), "utf8");

  console.log("\n========== FINAL REPORT ==========");
  console.table(
    report.filter(row => row.Status !== "Complete")
  );

  console.log("\nNew questions added:", totalAdded);
  console.log("Report saved:", reportFile);

  if (stopForQuota) {
    console.log("\nGemini quota limit detected. Run the same command again to resume.");
  } else {
    console.log("\nProcessing finished. Any pending topics can be resumed by rerunning.");
  }

  await mongoose.disconnect();
}

main().catch(async error => {
  console.error("\nSCRIPT ERROR:", error);
  try {
    await mongoose.disconnect();
  } catch {}
  process.exit(1);
});
