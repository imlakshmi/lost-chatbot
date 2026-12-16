// This file runs on Vercel's server, not in the browser.
// It keeps your Gemini API key secret. The photo is NOT saved anywhere.

const CATEGORIES = ["Wallet or bag", "Phone or electronics", "Keys", "ID card", "Bottle", "Books or stationery", "Clothing", "Other"];

// Free models to try, in order. If one is busy, the next one is used.
const MODELS = ["gemini-flash-latest", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];

// Wait for a short time (in milliseconds)
function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export default {
  async fetch(request) {
    // 1. Only accept POST requests from our web page
    if (request.method !== "POST") {
      return Response.json({ error: "Please use the chatbot to send a photo." }, { status: 405 });
    }

    // 2. Read the photo (a JPEG made small by script.js)
    const body = await request.json().catch(() => ({}));
    const image = body.image;
    if (typeof image !== "string" || image.length < 100 || image.length > 3000000) {
      return Response.json({ error: "Please choose a normal photo (JPG or PNG)." }, { status: 400 });
    }

    // 3. Get the secret key from Vercel Environment Variables
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return Response.json({ error: "API key missing. Add GEMINI_API_KEY in Vercel settings and redeploy." }, { status: 500 });
    }

    // 4. Write the instruction (prompt) for Gemini
    const prompt =
      "Look at this photo of a lost or found item and describe only what is clearly visible. " +
      "Do not guess the owner, brand or any personal details. Do not describe any people. " +
      "If unsure, say unknown. Keep it short. " +
      "Choose category from this list only: " + CATEGORIES.join(", ") + ". " +
      'Reply only with JSON in this shape: {"item":"...","category":"...","colour":"...","description":"one short sentence"}';

    // 5. Call Gemini. If it is busy (error 503), wait and try the next free model.
    let geminiReply;
    for (let i = 0; i < MODELS.length; i++) {
      const url = "https://generativelanguage.googleapis.com/v1beta/models/" + MODELS[i] + ":generateContent";
      geminiReply = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          contents: [{ parts: [
            { inline_data: { mime_type: "image/jpeg", data: image } },
            { text: prompt }
          ] }],
          generationConfig: { responseMimeType: "application/json" }
        })
      });
      if (geminiReply.ok) break;

      console.log("Gemini error:", MODELS[i], geminiReply.status, await geminiReply.text());
      // 400 or 403 means the key or photo is wrong, so trying again will not help
      if (geminiReply.status === 400 || geminiReply.status === 403) break;
      await wait(1000);
    }

    if (!geminiReply.ok) {
      let message = "Gemini could not answer (error " + geminiReply.status + "). Check the Vercel logs.";
      if (geminiReply.status === 429) message = "Free limit reached for now. Please wait a minute and try again.";
      if (geminiReply.status === 503) message = "Gemini is very busy right now. Please wait a minute and try again.";
      return Response.json({ error: message }, { status: 502 });
    }

    // 6. Take out Gemini's answer and send it back to the web page
    try {
      const data = await geminiReply.json();
      const text = data.candidates[0].content.parts[0].text;
      const result = JSON.parse(text);
      return Response.json({
        item: String(result.item || "unknown"),
        category: CATEGORIES.includes(result.category) ? result.category : "Other",
        colour: String(result.colour || "unknown"),
        description: String(result.description || "")
      });
    } catch (e) {
      return Response.json({ error: "Gemini gave an unexpected answer. Please try again." }, { status: 502 });
    }
  }
};
