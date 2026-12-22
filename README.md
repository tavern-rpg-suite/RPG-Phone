# RPG Phone

<p>
<img width="1672" height="941" alt="f1c8bf6d-dd7b-47d5-9579-c8536c12d8068" src="https://github.com/user-attachments/assets/c532a5ca-a759-4379-90ca-209c358d36ed" />
</p>

A SillyTavern extension that adds a **side messenger** to your roleplay — a magical phone that links your world to theirs. It lives apart from the main chat: characters text you about what's happening, and, most of the time, they **start the conversation themselves**.

**Version 2.7.0**

---

## ✨ Features

<img width="1700" height="702" alt="Skins" src="https://github.com/user-attachments/assets/4feee2d8-f722-4884-82a9-d862960ad925" />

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

---

## 📦 Install

Copy the `RPG-Phone` folder into:

```text
SillyTavern/data/<user>/extensions/
```

Reload SillyTavern and enable it in **Extensions → RPG Phone**.

## ⚙️ Setup

1. Enable **RPG Phone** and pick the **interface language** (English / Русский).
2. Fill in **API Settings** (URL / key / model) — any OpenAI-compatible text endpoint (local servers work with no key).
3. Press the 📱 button at the bottom-right and enable the contacts allowed to message or call you.
4. *(Optional)* Open **Voice calls** to configure live streaming, TTS providers, or speech recognition, and **Photos** to connect a cloud image API or ComfyUI.

**If replies come out cut off**, raise *Max reply tokens* — reasoning models spend part of the budget on hidden thinking. The extension also asks once for the missing tail and stitches it back together.

## ⏰ How initiative works

Periodically, each active conversation is checked based on thread silence, whether you left the last word to them, main-story pauses, elapsed days, and (when connected) recent diary mood. Back-off delays kick in after unanswered texts, and quiet hours or daily caps halt initiative completely. When a contact reaches out, the model receives a plain-language reason and writes naturally from it.

## 🔗 Works with the suite

- **RPG Diary** — every conversation gets its own separate diary chat (opened via the 📖 button in the input bar). Entries stay isolated from the main story, and main-story diaries can optionally feed long-term memory.
- **RPG Map & Locations** — shares character whereabouts and rooms inside the Map app and optionally feeds life-simulation updates into conversations.
- **Tavern RPG Hub** — shares API, image generation, and ComfyUI presets so you don't have to enter them twice.
- **Standalone & Local Models** — works completely on its own with both cloud APIs and local OpenAI-compatible text, image, TTS, and speech-recognition servers.

---

## 📱 Built-in Phone Apps & Screenshots

Switch into any of the phone skins (**Cute**, **Gothic**, **Lace**, or **Classic**) to unlock the full lock screen, customizable home screen, and built-in apps:

<p>
<img width="260" alt="Phone Home Screen" src="screenshots/home-apps.png" />
<img width="260" alt="Social Feed App" src="screenshots/feed-app.png" />
<img width="260" alt="Gift Shop App" src="screenshots/shop-gifts.png" />
<img width="260" alt="Contact History & Moments" src="screenshots/contact-history.png" />
</p>

---

## 🌍 Adding a Translation

UI strings are cleanly separated into modular locale files (`locales/ru.js` and `locales/en.js`), registered in `i18n.js`. To add a new language, copy one of the locale files, translate the strings, and add it to `LANGUAGES` in `i18n.js`.

## 💾 Storage

Conversations, contacts, and per-character state live in the extension's settings, keyed by character — so the phone keeps working even when a chat is closed or you're in a different story. Heavy binary files (generated/attached photos, custom wallpapers, and uploaded voice reference clips) are kept in the browser's IndexedDB so `settings.json` stays light.
