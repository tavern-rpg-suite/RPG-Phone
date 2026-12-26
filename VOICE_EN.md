<p align="center">
  <b>🇬🇧 English</b> &nbsp;·&nbsp; <a href="VOICE_RU.md">🇷🇺 Русский</a>
</p>

# How to set up voice in RPG Phone

Voices are chosen **per contact**: open the phone → open a chat with the character → tap the chat header → **TTS provider**.

First, go to **Extensions → RPG Phone → Voice notes** and check **Speak them with Tavern TTS**. This toggle is required for both voice notes and calls.

## Which option should I choose?

| Option | Cloned voice from audio clip | Hardware / requirements |
|---|---|---|
| A. System voices | No | Nothing extra |
| B. Gemini | No | Google AI Studio key, internet |
| C. XTTSv2 (local) | **Yes** | NVIDIA GPU recommended (runs on CPU, but slowly) |
| D. Fish Speech S2-Pro (local) | **Yes** | NVIDIA GPU with 24 GB+ VRAM, Linux or WSL |
| E. Cloud OpenAI-compatible TTS | Depends on provider | Provider API key, internet |

No strong GPU? Start with **B**. Want a custom cloned voice locally? Try **C**.

## A. System voices (quick test)
1. Open **Extensions** (the cube icon) → **TTS**.
2. Check **Enabled**, and under **Select TTS Provider** choose **System**.
3. Below, in **Voice Map**, assign a voice to the character or `[Default Voice]`.
4. In the phone contact settings, keep **TTS provider** set to **SillyTavern TTS**.

## B. Gemini
1. Get an API key from Google AI Studio.
2. In SillyTavern: plug icon (**API Connections**) → **Chat Completion** → **Google AI Studio** → paste your key.
3. In the phone contact settings: set **TTS provider** to **SillyTavern TTS + speaking style** → pick a voice and manner → press ▶.

Check Google AI Studio for current limits and pricing.

## C. XTTSv2: local voice cloning on your PC
Requires Python 3.10 or 3.11. Run these commands one by one in Windows PowerShell or Command Prompt:

```bat
mkdir C:\xtts
cd C:\xtts
python -m venv venv
venv\Scripts\activate
pip install xtts-api-server
pip install torch==2.1.1+cu118 torchaudio==2.1.1+cu118 --index-url https://download.pytorch.org/whl/cu118
python -m xtts_api_server
```

Line 6 is only needed for an NVIDIA GPU. On the first run, the model downloads automatically; if asked to accept the non-commercial license, enter `y`.

1. Place a clean `.wav` voice sample inside `C:\xtts\speakers` (10–30 seconds, single speaker, no music or background noise). The filename becomes the voice name.
2. In SillyTavern → **Extensions → TTS** → select **XTTSv2**, set URL to `http://localhost:8020` → check **Enabled**.
3. In **Voice Map**, assign the voice to the character.
4. In the phone contact settings, keep **TTS provider** set to **SillyTavern TTS**.

Keep the server window open while playing. Next time, run: `cd C:\xtts`, `venv\Scripts\activate`, `python -m xtts_api_server`.

## D. Fish Speech S2-Pro: voice cloning straight from the phone
Heavy option. Follow the official install guide: https://github.com/fishaudio/fish-speech (install section). In short, on Linux or WSL inside the `fish-speech` folder after installation:

```bash
hf download fishaudio/s2-pro --local-dir checkpoints/s2-pro
python tools/api_server.py --listen 127.0.0.1:8080 \
  --llama-checkpoint-path checkpoints/s2-pro \
  --decoder-checkpoint-path checkpoints/s2-pro/codec.pth \
  --decoder-config-name modded_dac_vq
```

1. **Extensions → RPG Phone → Live Voice Call (Full-Duplex)** → **Expressive TTS providers** → set **Local TTS server URL** to `http://127.0.0.1:8080`, model `s2-pro`.
2. In the phone contact settings → set **TTS provider** to **Local TTS · Voice cloning** → click **Upload voice ref** (audio clip up to 15 MB) and enter the exact transcript spoken in the clip.
3. Press ▶.

## E. Cloud OpenAI-compatible TTS
1. **Extensions → RPG Phone → Live Voice Call (Full-Duplex)** → **Expressive TTS providers**: fill in your provider's TTS URL, API key, and model.
2. In the phone contact settings → set **TTS provider** to **External TTS API (RPG-Phone)** → pick a voice from the list or **Custom voice / ID** → press ▶.

## Troubleshooting
- **"{name} has no voice"** — assign a voice in **TTS → Voice Map** or set `[Default Voice]`.
- **Local server is silent** — check that its terminal window is still open and has no errors.
- **Using SillyTavern from your phone** — `127.0.0.1` inside RPG Phone points to your phone itself. For option **D**, enter your PC's local network IP and start the server with `--listen 0.0.0.0:8080` (on your private LAN only — do not expose it to the internet).
- **Browser did not autoplay audio** — tap the voice message bubble manually.

Only clone your own voice or the voice of someone who gave explicit permission.
