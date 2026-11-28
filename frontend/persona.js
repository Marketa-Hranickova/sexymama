// Persona picker: Default / Sexy Daddy / Sexy Mama.
// Tapping a button selects the persona and plays its sample clip from frontend/voices/.
// The call itself then uses the matching Gemini voice and style (locked into the token by the backend).

(function () {
  let current = "default";
  const preview = new Audio();
  const buttons = document.querySelectorAll("#persona-picker .persona");

  function stopPreview() {
    preview.pause();
    preview.currentTime = 0;
    buttons.forEach((b) => b.classList.remove("playing"));
  }

  buttons.forEach((button) => {
    button.addEventListener("click", () => {
      current = button.dataset.persona;
      buttons.forEach((b) => {
        const on = b === button;
        b.classList.toggle("selected", on);
        b.setAttribute("aria-checked", on ? "true" : "false");
      });
      stopPreview();
      preview.src = `voices/${current}.mp3`;
      preview.play().then(() => button.classList.add("playing")).catch(() => {});
    });
  });

  preview.addEventListener("ended", stopPreview);

  // Hide the picker during the call, show it again afterwards
  const picker = document.getElementById("persona-picker");
  window.addEventListener("call:connecting", () => { stopPreview(); if (picker) picker.hidden = true; });
  window.addEventListener("call:ended", () => { if (picker) picker.hidden = false; });

  window.Persona = { current: () => current, stopPreview };
})();