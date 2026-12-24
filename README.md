# المبنى الحي · Living Building

A building that hears its problems and hands them to its students.

Anyone in the College of AI, University of Baghdad, can report a problem on the second floor in one
sentence. The site turns it into a project card with a method, the data to collect and a number to
measure. A student reserves it as a course or graduation project, a supervisor approves it, and the
building gets a little better every year.

**Live site: https://alizaid008.github.io/Green-college/**

[![The floor at ten in the evening, with the rooms that waste energy still lit](preview.jpg)](https://alizaid008.github.io/Green-college/)

## The idea in one picture

The home page is a 3D model of the floor, and the day passes over it. By day the classrooms fill and
empty. After working hours everyone goes home and the rooms go dark, except the ones with an energy
idea nobody has claimed. Reserve the idea and the light in that room goes out. Finish it and a plant
grows there.

## From problem to project

1. **Heard.** Someone writes the problem and picks the place.
2. **Card.** The project factory sizes it (quick fix, course assignment or graduation project), gives
   it a track and checks whether the catalogue already has it.
3. **Reserved.** One student holds it. The hold ends after 21 days without a supervisor's approval.
4. **Done.** The supervisor marks it finished and the estimate is replaced by a real measurement.

## What is on the site

| Page | What it does |
|---|---|
| Building | The 3D floor. Press a room to see its problems, or drag the hour to watch the day change. A flat plan is one button away. |
| Voice | Report a problem or bring your own idea, and get a project card. |
| Catalogue | 24 sample ideas you can search, filter and reserve. |
| Advisor | A chat about your idea, a chat with the building itself, and a rough cost and saving estimate. |
| Dean's brief | The year's plan, ranked by estimated impact and number of reports, ready to copy or print. |
| Impact | What the ideas could save, and what has been achieved. |

Arabic is the main language, with a full English version. The "View as" menu shows the site as a
student, a supervisor or the dean.

## What is real and what is sample data

The 24 ideas are samples and every saving is a rough estimate, not a measurement. The floor plan was
drawn from a hand sketch and furnished by imagination. In the live demo each visitor's changes stay in
their own browser.

## How it is built

Plain HTML, CSS and JavaScript with no build step. The 3D floor uses three.js. The AI runs through a
small function on Vercel so its key stays private, and if it is unreachable the factory falls back to
keyword sorting. Supabase adds sign-in and shared data when it is turned on.

| File | What it is |
|---|---|
| `index.html` | Pages, text in both languages, ideas, reservations and roles |
| `building.js` | The 3D floor, made from the same room coordinates as the flat plan |
| `style.css`, `fonts/`, `vendor/` | Design, fonts and three.js |
| `api/ai.js` | Passes AI requests to Groq and keeps the key secret |
| `config.js` | Address of the AI function, and the sign-in settings |
| `supabase/schema.sql` | Tables, roles and access rules for shared data |

To run it on your computer: `python -m http.server`, then open http://localhost:8000

## Setup

<details>
<summary>Turn on the AI (free)</summary>

1. Make an API key at groq.com.
2. In Vercel choose "Add New Project" and import this repository. No settings need changing.
3. Open Settings > Environment Variables, add `GROQ_API_KEY`, and redeploy.
4. Put the function's address in `config.js`: `aiUrl: "https://YOUR-PROJECT.vercel.app/api/ai"`.

The function answers only `alizaid008.github.io` and localhost, 20 requests a minute per visitor. Add
other sites to `ALLOWED_ORIGINS` in Vercel. Optional variables: `AI_MODEL` for another model, and
`AI_URL` for another OpenAI-compatible provider.

Chat messages stay in the page's memory and are gone when the tab closes. They are sent to the AI
provider to get a reply, and `api/ai.js` does not log or store them.
</details>

<details>
<summary>Turn on sign-in and shared data</summary>

| Role | Can do |
|---|---|
| Student | Report problems, add and reserve ideas, use the advisor, read the plan |
| Supervisor | The same, plus approve reservations, mark projects done, set the plan's size and write its letter |
| Dean | Read the brief and endorse the plan |

1. Create a project at supabase.com and run `supabase/schema.sql` in its SQL Editor.
2. Set your university's email domain:
   `update public.allowed_domains set domain = 'your-university.edu.iq' where domain = 'example.edu.iq';`
3. In Authentication > URL Configuration, set the Site URL to your address and add it under Redirect URLs.
4. Copy the Project URL and the `anon` `public` key into `config.js`, and list your domain in `allowedDomains`.
5. In Vercel, add `SUPABASE_URL` and `SUPABASE_ANON_KEY` so the AI answers only signed-in people. Redeploy.
6. Sign in once, then give yourself a role:
   `update public.profiles set role = 'dean' where email = 'you@your-university.edu.iq';`

The database enforces these rules itself. Supabase's own email sender allows only a few messages an
hour, so connect another one before opening it to a whole college.
</details>

<details>
<summary>Use it for another building</summary>

In `index.html`, change `ROOMS` (names, sizes and positions), `SEEDS` (the sample ideas) and `HOLD`
(how long a reservation lasts). Both the 3D floor and the flat plan are drawn from `ROOMS`.
</details>

## Credits

Made by Ali Zaid Mohammed Ali for the "Our Future is Green" competition. Fonts: Amiri, Marcellus and
IBM Plex Sans Arabic (SIL Open Font License). 3D library: three.js (MIT).
