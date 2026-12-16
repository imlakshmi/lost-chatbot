// This file runs in the browser. It has NO API key in it.
// Reports are saved in this browser (localStorage), so test on one computer.

const chat = document.getElementById("chat");
const choices = document.getElementById("choices");
const typeBox = document.getElementById("typeBox");
const userText = document.getElementById("userText");
const photoInput = document.getElementById("photoInput");

const CATEGORIES = ["Wallet or bag", "Phone or electronics", "Keys", "ID card", "Bottle", "Books or stationery", "Clothing", "Other"];

let report = {};        // the report we are filling in now
let waitingFor = "";    // which question the chatbot asked last

// ---------- Small helpers ----------

function say(text, who) {
  const div = document.createElement("div");
  div.className = "msg " + (who || "bot");
  div.textContent = text;          // textContent keeps the page safe
  chat.appendChild(div);
  chat.scrollTop = chat.scrollHeight;
  return div;
}

function showChoices(list) {
  choices.innerHTML = "";
  list.forEach(function (label) {
    const btn = document.createElement("button");
    btn.textContent = label;
    btn.onclick = function () { answer(label); };
    choices.appendChild(btn);
  });
}

function ask(question, field, buttons) {
  say(question);
  waitingFor = field;
  showChoices(buttons || []);
}

function loadReports() {
  return JSON.parse(localStorage.getItem("reports") || "[]");
}

function saveReport(r) {
  const all = loadReports();
  all.push(r);
  localStorage.setItem("reports", JSON.stringify(all));
}

// ---------- The conversation ----------

function start() {
  report = {};
  say("Hi! I am the Campus Lost and Found chatbot.");
  ask("Did you lose an item or find an item?", "type", ["I lost an item", "I found an item"]);
}

function answer(text) {
  text = text.trim();
  if (!text || !waitingFor) return;
  say(text, "user");
  choices.innerHTML = "";

  if (waitingFor === "type") {
    report.type = text.toLowerCase().includes("found") ? "found" : "lost";
    ask("What is the item? (for example: wallet, water bottle, calculator)", "item");
  } else if (waitingFor === "item") {
    report.item = text;
    ask("Which category is it?", "category", CATEGORIES);
  } else if (waitingFor === "category") {
    report.category = text;
    ask("What colour is it?", "colour");
  } else if (waitingFor === "colour") {
    report.colour = text;
    ask("Where was it " + report.type + "? (for example: library, canteen)", "location");
  } else if (waitingFor === "location") {
    report.location = text;
    ask("When was it " + report.type + "? (for example: today, 14 Dec)", "date");
  } else if (waitingFor === "date") {
    report.date = text;
    ask("Can you add a photo? AI will describe the item.", "photo", ["Add a photo", "Skip"]);
  } else if (waitingFor === "photo") {
    if (text === "Add a photo") {
      waitingFor = "photo";
      photoInput.click();
      showChoices(["Add a photo", "Skip"]);
      return;
    }
    askDetails();
  } else if (waitingFor === "confirm") {
    if (text === "Yes") {
      report.aiDescription = report.aiGuess;
    } else {
      say("No problem. I will use only your own words.");
    }
    askDetails();
  } else if (waitingFor === "details") {
    report.details = (text.toLowerCase() === "no" || text.startsWith("No more details")) ? "" : text;
    finish();
  } else if (waitingFor === "again") {
    chat.innerHTML = "";
    start();
  }
}

function askDetails() {
  ask("Last step: any other details? (brand, stickers, what is inside) Do not type phone or ID numbers.\nType them and press Send, or click the button to save your report.", "details", ["No more details, save my report"]);
  userText.focus();
}

function finish() {
  report.time = new Date().toISOString();
  delete report.aiGuess;
  saveReport(report);
  say("Thank you. Your " + report.type + " report is saved.");

  const matches = findMatches(report);
  if (matches.length === 0) {
    say("No possible matches yet. Please check again later.");
  } else {
    say("I found " + matches.length + " possible match(es):");
    matches.forEach(function (m) {
      say(
        m.type.toUpperCase() + ": " + m.colour + " " + m.item + " (" + m.category + ")\n" +
        "Place: " + m.location + ", When: " + m.date +
        (m.aiDescription ? "\nAI photo description: " + m.aiDescription : "") +
        (m.details ? "\nDetails: " + m.details : ""),
        "match"
      );
    });
    say("This is only a possible match. Please go to the college office. A staff member must check the item before it is returned.");
  }
  ask("Do you want to report another item?", "again", ["Start again"]);
}

// ---------- Matching (simple scoring, no AI) ----------

function words(text) {
  return (text || "").toLowerCase().split(/[^a-z0-9]+/).filter(function (w) { return w.length > 2; });
}

function sharesWord(a, b) {
  const wa = words(a);
  return words(b).some(function (w) { return wa.includes(w); });
}

function findMatches(r) {
  const opposite = (r.type === "lost") ? "found" : "lost";
  const myWords = r.item + " " + r.details + " " + (r.aiDescription || "");

  return loadReports()
    .filter(function (other) { return other.type === opposite; })
    .map(function (other) {
      let score = 0;
      if (other.category === r.category) score += 3;
      if (sharesWord(other.colour, r.colour)) score += 2;
      if (sharesWord(other.location, r.location)) score += 2;
      if (sharesWord(other.item + " " + other.details + " " + (other.aiDescription || ""), myWords)) score += 2;
      return { report: other, score: score };
    })
    .filter(function (x) { return x.score >= 5; })
    .sort(function (a, b) { return b.score - a.score; })
    .slice(0, 3)
    .map(function (x) { return x.report; });
}

// ---------- Photo: make it small, then ask Gemini (through api/identify.js) ----------

function shrinkPhoto(file) {
  return new Promise(function (resolve, reject) {
    const img = new Image();
    img.onload = function () {
      const scale = Math.min(1, 800 / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.8));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

photoInput.addEventListener("change", async function () {
  const file = photoInput.files[0];
  photoInput.value = "";
  if (!file) return;
  choices.innerHTML = "";

  let dataUrl;
  try {
    dataUrl = await shrinkPhoto(file);
  } catch (e) {
    ask("Sorry, I could not open that photo. Try another one, or skip.", "photo", ["Add a photo", "Skip"]);
    return;
  }

  // Show the photo in the chat (it is NOT saved)
  const bubble = say("", "user");
  const img = document.createElement("img");
  img.src = dataUrl;
  bubble.appendChild(img);

  waitingFor = "";
  const thinking = say("Looking at your photo...");

  try {
    const reply = await fetch("/api/identify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image: dataUrl.split(",")[1] })
    });
    const data = await reply.json();
    thinking.remove();

    if (data.error) {
      say("Sorry: " + data.error);
      askDetails();
      return;
    }
    report.aiGuess = data.colour + " " + data.item + " (" + data.category + "). " + data.description;
    ask("The photo looks like: " + report.aiGuess + "\nIs that right?", "confirm", ["Yes", "No"]);
  } catch (e) {
    thinking.remove();
    say("Could not reach the server. Check your internet. We will continue without the photo.");
    askDetails();
  }
});

// ---------- Typing box and buttons ----------

typeBox.addEventListener("submit", function (event) {
  event.preventDefault();
  // These questions need a button, not typing
  if (["photo", "confirm", "again"].includes(waitingFor)) return;
  answer(userText.value);
  userText.value = "";
});

// Start over at any time. Saved reports are kept.
document.getElementById("newBtn").addEventListener("click", function () {
  chat.innerHTML = "";
  start();
});

document.getElementById("clearBtn").addEventListener("click", function () {
  localStorage.removeItem("reports");
  chat.innerHTML = "";
  start();
});

start();
