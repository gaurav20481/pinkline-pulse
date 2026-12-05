🚇 PinkLine Pulse

Commute, Parking & Headphone Alert Co-Pilot for Pune Metro (Pink Line 3)

Built live on a moving Pune Metro Pink Line train during Build with Gemini: Pune Metro Edition (Pre-DevFest Pune 2026 by GDG Pune) on December 5, 2026.

🎯 The Problem

Pune Metro's newly launched Pink Line (District Court to Maan, Hinjewadi) opened in phases, leaving daily IT commuters, students, and first-time riders with four real-world friction points that standard map apps miss:

Phased Rollout Confusion: Only 19 of the 23 stations are operational as of December 2026, while 4 stops (Baner Gaon, Baner–Pashan Link Road, Bhosalenagar–RBI, and Shivaji Nagar) remain skipped/under construction.

Parking Dead Ends: Pink Line stations have zero dedicated 4-wheeler parking and limited 2-wheeler slots that fill up rapidly during office hours.

District Court Two-QR Interchange Rule: Switching between Line 3 (PMRDA / Puneri Metro) and Lines 1–2 (Maha Metro) at District Court requires two separate QR tickets (unless using an NCMC card).

Missed Stops With Headphones: Commuters listening to music, podcasts, or calls frequently miss audio announcements and overshoot their destination.

💡 The Solution

PinkLine Pulse is a zero-login, mobile-first, multilingual (English | मराठी | हिंदी) web co-pilot designed to handle the entire door-to-door Pink Line commute across three tabs:

1. 🗺️ Plan, Park & Book (Gemini + Google Search Grounding)

Live Station & Route Check: Tracks December 2026 operational vs. skipped stations so commuters never head to a closed stop.

2W / 4W Parking & Feeder Assistant: Warns 4-wheeler commuters early about zero station car parking and recommends realistic feeder, drop-off, or external parking alternatives.

District Court Two-QR Alert: Automatically flags the two-QR ticket requirement whenever a trip crosses between Pink Line and Purple/Aqua lines.

1-Tap Official Ticketing: Drives paperless adoption via direct redirects to Pune Metro's official WhatsApp Bot (+91 94201 01990) and the Pune Metro mobile app.

2. 🎧 Headphone & Vibration Alert (Browser GPS + Haptics + Speech)

1-Stop-Early Proximity Trigger: Uses live browser geolocation (navigator.geolocation.watchPosition) to monitor distance to the target exit station.

Triple Sensory Alert: Simultaneously triggers repeating haptic vibration (navigator.vibrate), a spoken multilingual headphone cue (speechSynthesis in English, Marathi, or Hindi), and a high-contrast Exit Gate banner.

Demo Simulator: Includes a built-in "Simulate 1 Stop Before" mode for instant testing and live stage demonstrations.

3. 📸 Snap-a-Sign (Gemini Vision)

Lets commuters snap or upload a photo of any station map, concourse directory, or overhead board.

Uses Gemini Vision to return one clear, bold next-step walking instruction in the user's chosen language.

🛠️ Tech Stack

AI & Multimodal: Google AI Studio, Gemini API (Google Search Grounding & Gemini Vision)

Deployment & Hosting: Google Cloud Run

Frontend & Device APIs: Responsive Web App, Web Geolocation API, Web Vibration API, Web Speech API (speechSynthesis)

🚀 Live Links & Submission

Live Deployed App: [Paste your Google Cloud Run URL here]

Judging Presentation: [Paste your Google Slides link here]

⚙️ Local Setup

Clone the repository:

git clone https://github.com/YOUR_USERNAME/pinkline-pulse.git
cd pinkline-pulse


Install dependencies:

npm install


Set your Gemini API key as an environment variable (never commit .env files to GitHub):

export GEMINI_API_KEY="your_api_key_here"


Run the development server:

npm run dev


👥 Team

Built with ❤️ on a moving Pune Metro train by:

Gaurav Kumar Ray
Gautam Chaudhary 
Aalok Sharma
Atharva Sawant 
Tags: #BuildWithGemini #GDGPune #DevFestPune2026 #PuneMetro
