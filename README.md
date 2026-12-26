# 📱 RPG Phone

<p align="center">
  <img src="screenshots/main.jpeg" alt="RPG Phone banner" width="100%" />
</p>

<p align="center">
  <b>🇬🇧 English</b> &nbsp;·&nbsp; <a href="README_RU.md">🇷🇺 Русский</a>
</p>


A SillyTavern extension that adds a separate **in-world phone** to your roleplay. Characters can text, send photos and voice notes, post in a social feed, and call you on their own — without cluttering your main chat.

**Version 2.9.0**

---

## ✨ Features

### 💬 Messaging & Living Initiative
- 📱 **A separate thread per character** — isolated history, initiative state, and diary. Chatting with one contact never leaks into another.
- ⏰ **Real initiative & pacing** — conversations start naturally from silence, stalls in the main story, unanswered texts, time of day, and diary mood. Characters back off if ignored, respect quiet hours and daily caps, and know the real date, weekday, and elapsed time.
- 🟢 **Live messaging & presence** — sequential multi-bubble delivery with typing interruption when you start writing, online / recent / quiet-hours / typing status indicator in the chat header, clickable in-app notification banners while you're in SillyTavern, and a **New messages** unread divider when opening a thread.
- 📷 **Rich media both ways** — send your own photos or files with captions, receive voice notes as waveform players and photo cards with descriptions, and draw real photos via cloud image APIs or your local ComfyUI (tap-to-draw or automatic). Not happy with a picture? Redraw it while the previous image stays visible until the new one arrives.
- ✨ **Reactions & full message control** — both characters and you can react with emojis (your reactions are fed back into chat context). Edit or delete any line, reroll any reply, or cancel a hung request straight from the typing bubble.
- 🌙 **Micro-events & living world** — optional silent *"typing…"* moments, accidental wrong-chat texts followed by a quick correction, background catch-up while you're away, and autonomous group chatter.

### 👥 Groups & Multi-Character Casts
- 🎭 **One card, many people** — define a cast list for any RP card so each character texts under their own name and avatar. NPCs recorded in *RPG Diary* for that character are recognised automatically.
- 👥 **Focused group chats with goals** — chat in open SillyTavern groups or custom phone groups with an optional **goal/topic** field, per-character talkativeness sliders, and compact speaker-only context that saves tokens and keeps outside NPCs from leaking in.
- 💌 **Warm group invites** — new group chats can start on their own with a few lines of prior banter already waiting when you join.

### 🎙️ Voice Notes & Full-Duplex Voice Calls
- 📞 **Calls & voicemail** — characters can call instead of texting, or you can dial them directly. Live calls feature a speaking avatar ring and clean transcripts that fold into a single summary line once finished; missed calls leave a voicemail message (with automatic filtering so internal notes never appear as audio).
- 🎧 **Full-duplex live calls** — optional streaming replies with instant barge-in when you interrupt, microphone Voice Activity Detection (VAD) with configurable silence, threshold, and hesitation timing, plus an optional separate fast LLM endpoint just for calls.
- 🗣️ **Flexible TTS & speech recognition** — choose built-in Tavern TTS, an OpenAI-compatible TTS API, or a local voice-cloning TTS server with per-character voice selection, speaking manner, reference audio clip upload, and consistent speaker seed. Voice input supports Whisper-compatible APIs, local emotion-aware speech recognition, or hybrid mode.

### 📱 Built-in Phone Apps
- 🔒 **Lock Screen & Multi-Page Home** — unread previews, upcoming calendar reminders, weather widget, swipeable app pages, draggable window, resizable scale (80%–130%), and custom wallpapers with a dim slider.
- 📰 **Social Feed** — characters post updates and snapshots that arrive gradually one by one; like, comment, and drop quick emoji reactions (`❤️`, `😂`, `😮`, `🔥`).
- 💞 **Contacts & Quick Settings Sheet** — tap a chat header for quick per-contact controls, or open the full contact card for relationship history, shared milestones, appearance notes (with vision-assisted reading from the avatar), per-character prompt override, **Mute / Hide / Block**, and **Clear chat** (2-tap confirm).
- 🗂️ **Gallery, Calendar, Map, Mail, Music, Gift Shop & Sparks** — browse saved photos with favourites, track birthdays and reminders, inspect an interactive district/room map with location sharing, read letters in Mail with toggleable Unknown Numbers & rumours, explore each character's soundtrack playlist, and earn Sparks to send world-themed gifts (plus view *My gifts* received from contacts).

### 🎨 Customization, Memory & Efficiency
- 🖌️ **Five skins** — the original floating **Arc** (with an optional Lite mode) or full phone shells: **Cute**, **Gothic**, **Lace**, and **Classic**. Custom rounded dropdowns, checkboxes, and range sliders are styled across every skin and settings panel.
- ✏️ **Editable system prompt presets** — switch between *Main*, *Short replies*, *Live chat*, or your own custom prompt (preserved while previewing presets), with per-character preset overrides and one-click reset.
- 🧠 **Smart memory & token savings** — adjustable main-chat and thread depth (isolated so characters from another story never see the open chat), optional *RPG Diary* memory and *RPG Map* life-simulation awareness, automatic context ceiling trimming, and automatic compression of long character cards into cached briefs.
- 🌍 **Bilingual UI (EN / RU)** — full English and Russian interface, easy to translate via `locales/`.


## Install

1. Copy the `RPG-Phone` folder into `SillyTavern/data/<user>/extensions/`.
2. Reload SillyTavern in your browser.
3. Open **Extensions → RPG Phone**.

---

## Recommended models

These models were tested with RPG Phone and work well out of the box (any other OpenAI-compatible models work too):

| Purpose | Model |
|---|---|
| **Text & chats** | `minimax-m2.1` |
| **Cloud TTS (voice)** | `fish-audio/s3-pro` |
| **Photos from characters** | `google/gemini-3.1-flash-image` |

---
## Quick start

Follow these 5 steps to send your first message in a couple of minutes.

### 1. Turn the phone on and pick a language
Open **Extensions → RPG Phone**. Check **Enable the phone** and select **English** or **Русский** on the right. To make characters reply in a different language than the UI, type it into **Reply language** right below (leave empty for automatic).

### 2. Fill in the text API
In the **API** block, enter your **URL** (for example `https://openrouter.ai/api/v1`), **API key**, and **Model** (for example `google/gemma-4-31b-it`). If you already use **Tavern RPG Engine**, leave the key empty to borrow it. Local servers work without a key.

### 3. Test the connection
Click **Test connection**.
**What you'll see:** `✓ connected` appears right below the button.

![Quick start: enable the phone and fill in API settings](screenshots/en/quickstart-api.png)

### 4. Add a character to the phone
Click the phone button at the bottom-right corner of SillyTavern and open **Contacts**. Flip the switch next to a character so it turns green (number **1** on the image below).

### 5. Open the chat and say hello
Tap the character's name (number **2** on the image below) and send your first message.
**What you'll see:** a separate chat window opens, and the character replies as if texting you from their own phone.

![Quick start: enable a character in Contacts and open the chat](screenshots/en/quickstart-contacts.png)

---

## How to set up voice and live calls

**What you need first:** either SillyTavern's built-in **TTS** extension enabled, a Google key saved in SillyTavern, an external OpenAI-compatible TTS API, or a local TTS server.

### Step 1. Turn on voice notes and (optional) live call providers
Open **Extensions → RPG Phone**:
1. Check **Speak them with Tavern TTS** under **Voice notes** (required for both voice notes and calls).
2. *(Optional)* Open **Live Voice Call (Full-Duplex)** → **Dedicated call LLM (optional)** if you want a separate fast model just for voice calls. Leave empty to use the phone's main API.
3. *(Optional)* Under **Expressive TTS providers**, fill in the URL, key, and model for an external OpenAI-compatible TTS API and/or your local voice-cloning server (for example `http://127.0.0.1:8080`, model `s2-pro`).
4. *(Optional)* Under **Speech recognition & emotion detection (STT)**, choose your mode (**Hybrid**, **Whisper API**, **SenseVoiceSmall**, or **Off**) and speech language.

**What you'll see:** all chosen model URLs and keys stay saved in the extension settings.

![Voice settings: Tavern TTS toggle, dedicated call LLM, TTS providers and STT](screenshots/en/voice-settings.png)

### Step 2. Pick a TTS provider for a character
Open the phone and go to a chat with the character:
1. Tap the character's **name / online status** in the top header.
2. Open the **TTS provider** dropdown and choose the mode for this character.

**What you'll see:** a short description under each option and a one-line hint below the dropdown showing where that mode gets its key and voice.

![Voice setup per contact: tap the chat header, then choose a TTS provider](screenshots/en/voice-contact.png)

### Which TTS provider should I pick?

| Option in the list | What it uses |
|---|---|
| **SillyTavern TTS** | Voices and provider from SillyTavern TTS settings. |
| **SillyTavern TTS + speaking style** | Uses the key saved in SillyTavern, while letting you pick a voice and speaking style per character. |
| **External TTS API (RPG-Phone)** | Custom URL, key, model, voice and speaking style configured in the extension. |
| **Local TTS · Voice cloning** | Local server with a reference voice file (`.wav` / `.mp3`). |

For detailed local installation and voice cloning steps, see [VOICE_EN.md](VOICE_EN.md).

---

## How to enable character photos

**What you need first:** an OpenAI-compatible image API, OpenRouter image model, or local **ComfyUI** running with `--enable-cors-header`.

### Step 1. Connect an image provider
Open **Extensions → RPG Phone → Photos from characters**:
1. Check **Draw the photos they send**. *(Optional: check **As soon as they arrive** to draw photos automatically.)*
2. Choose **API type** (or keep **Detect automatically**) and fill in **Image API URL**, **Image API key**, and **Model** (for example `flux-schnell`).

**What you'll see:** the photo settings stay saved, and newly generated or attached images are stored as regular files inside `SillyTavern/data/<user>/user/images/RPG-Phone/`. Older images saved earlier in the browser continue to open normally.

![Photo settings: turn on drawing and fill in Image API URL, key and model](screenshots/en/photos-settings.png)

### Step 2. Develop a photo inside the chat
When a character sends a photo description:
1. Tap **Develop** on the photo card in the chat.
2. Wait for the picture to appear above the caption.

**What you'll see:** the card turns into a full image bubble (you can also view it in **Gallery**).

![Photo in chat: undeveloped photo card and finished picture](screenshots/en/photos-chat.png)

---

## How to set up casts and group chats

- **Several characters inside one card:** open **Contacts** → tap the sliders icon next to the card → open **Setup** → list extra names under **Who else lives in this card** (comma-separated).
- **Aliases and nicknames:** fill in **Other names** so nicknames map to the right character instead of creating a duplicate contact.
- **Custom group chats:** open **Contacts** → tap **+ New group**, pick 2+ characters, and add a name and optional goal so they stay on topic.

---

## Skins and built-in apps

Open **Extensions → RPG Phone → Skin** to switch between floating **Bubbles** and four full phone shells (**Cute**, **Gothic**, **Lace**, **Classic**). You can also set a custom wallpaper, scale the phone (`80%`–`130%`), and use built-in apps: **Messages**, **Feed**, **Gallery**, **Calendar**, **Maps**, **Mail**, **Music**, **Shop**, and **Contacts**.

![Phone skins: Classic, Cute, Gothic and Lace](screenshots/phone-skins.png)

<p>
<img width="210" alt="Phone Home Screen" src="screenshots/home-apps.png" />
<img width="210" alt="Social Feed App" src="screenshots/feed-app.png" />
<img width="210" alt="Gift Shop App" src="screenshots/shop-gifts.png" /><img width="210" alt="Contact History & Moments" src="screenshots/contact-history.png" />
</p>

---

## Works with the suite

- **RPG Diary** — separate diary chat per phone thread, plus optional long-term memory.
- **RPG Map & Locations** — shares rooms and character locations inside **Maps**.
- **Tavern RPG Hub** — shares API, image, and ComfyUI presets across extensions.
- **Standalone & local** — works on its own with both cloud APIs and local servers.

---

## Not working?

| Symptom | What to check |
|---|---|
| Phone stays silent or shows an AI error | Check **API** URL, key, and model, then click **Test connection**. Make sure the character is switched ON in **Contacts**. |
| Replies get cut off mid-sentence | Raise **Reply length, tokens** in **Extensions → RPG Phone → API** (reasoning models spend tokens on hidden thinking). |
| No voice in notes or calls | Turn on **Speak them with Tavern TTS**. If using **SillyTavern TTS**, check the character's voice in **Extensions → TTS → Voice Map**. |
| Photos do not draw | Turn on **Draw the photos they send** and check URL + model. For local ComfyUI, start it with `--enable-cors-header`. |
| Phone disappeared | Click the floating phone button in the bottom-right corner of SillyTavern, or verify **Enable the phone** is checked. |

---

## Storage & translations

- Chat threads and per-character state live in extension settings.
- New generated photos, attachments, wallpapers, and reference images are saved as files in `SillyTavern/data/<user>/user/images/RPG-Phone/`. Legacy browser-stored photos (`IndexedDB`) remain readable.
- UI translations live in `locales/en.js` and `locales/ru.js` (registered in `core/i18n.js`).
