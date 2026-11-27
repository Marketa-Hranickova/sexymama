// Frontend skeleton for AI Plumber.
// A: connection to the live API (audio + camera frames).  C: screens and report.

const startBtn = document.getElementById("start-btn");
const endBtn = document.getElementById("end-btn");

startBtn.addEventListener("click", () => {
  // TODO (A): ask the backend for a token, open the live session,
  // start the camera and microphone, stream audio and 1 frame per second
});

endBtn.addEventListener("click", () => {
  // TODO (A): close the session, then ask the backend for the summary
  // TODO (C): show the report screen
});

// TODO (A): handle tool calls from the AI (see contract/tools.json) and send them to the backend
// TODO (C): show the safety screen when escalate_safety is called
