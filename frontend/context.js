// context.js (owner: B): tell the AI what the user picked on the start screens (problem + DIY level).
// The system prompt is locked in the token, so this goes in as the first text message after connecting.
// It is marked as app context, so the AI can skip intake questions it already has answers to.
(function () {
  const PROBLEM = {
    drip: "a dripping tap",
    drain: "a blocked drain",
    toilet: "a toilet that keeps running",
    weak: "a tap with weak flow",
    notsure: "a leak or problem they are not sure about",
  };
  const LEVEL = {
    beginner: "beginner (new to DIY). Prefer Level 1 steps.",
    intermediate: "intermediate (some DIY experience).",
    advanced: "advanced (handy). Level 2 steps are fine if they have the tool and want to try.",
  };

  let sent = false;
  window.addEventListener("call:connecting", () => { sent = false; });
  window.addEventListener("call:connected", () => {
    if (sent || !window.Mama || !window.Engine || !Engine.client) return;
    sent = true;
    const c = window.Mama.choice();
    const problem = PROBLEM[c.need] || PROBLEM.notsure;
    const level = LEVEL[c.level] || LEVEL.beginner;
    try {
      Engine.client.sendTextMessage(
        `[APP CONTEXT - chosen by the user on the start screen, not spoken] Problem: ${problem}. ` +
        `DIY level: ${level} Do not ask again what the problem is in general; still ask where exactly, ` +
        "since when, what they tried and which tools they have. All safety rules apply as always. " +
        "Speak English by default; German only if the user speaks German or asks for it. Never mix languages, never any other language."
      );
    } catch (err) {
      console.warn("Could not send app context:", err);
    }
  });
})();
