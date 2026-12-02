# Section Quiz: setup guide

A free quiz website for **Computer Science Fundamentals**.

- Students sign in with their university Google account (`<ID>@fa-hists.edu.eg`).
- They can only start during their section's time.
- Each student gets random questions.
- Leaving the page counts as a warning; 3 warnings close the exam.
- Grading happens on the server, and grades go into your existing Excel sheet.

| Part | Service | Cost |
|---|---|---|
| Database, Google login, grading | Supabase (free plan) | Free |
| The website | GitHub Pages | Free |
| Login | Google Cloud OAuth client | Free |

Setup takes about 30–45 minutes, once.

---

## 1. Create the Supabase project
1. Go to supabase.com, sign up, and click **New project**. Pick the region **Frankfurt (eu-central-1)**, which is the closest to Egypt.
2. Open **SQL Editor**, then **New query**. Paste all of `supabase/schema.sql` and click **Run**.
3. Start another new query. Paste `supabase/seed_students.sql` and click **Run**. This loads 626 students: sections 1–6, plus 37 students with no section.
4. Make yourself admin. Use the Google account you'll sign in with:
   ```sql
   insert into admins(email) values ('your.account@fa-hists.edu.eg');
   ```
5. Optional, for testing with your old student account:
   ```sql
   insert into students values ('220210319', 'Test Student', 1);
   ```
6. Go to **Project Settings → API** and copy the **Project URL** and the **anon public** key.

## 2. Create the Google login
1. Go to console.cloud.google.com and create a project, for example "Section Quiz". Sign in with your **university** account if you can.
2. Open **APIs & Services → OAuth consent screen**. Choose **Internal** if it's offered: then only `@fa-hists.edu.eg` accounts can sign in at all. Otherwise choose External and publish the app. Fill in the app name and your email.
3. Open **Credentials → Create credentials → OAuth client ID** and choose type **Web application**.
   - Under **Authorized redirect URIs**, add `https://<your-project-ref>.supabase.co/auth/v1/callback`.
4. Copy the Client ID and Client secret. In Supabase, go to **Authentication → Sign In / Providers → Google**, turn it on, paste both values, and save.

## 3. Put the website online (GitHub Pages)
1. Open `config.js` and fill in `SUPABASE_URL` and `SUPABASE_ANON_KEY`.
   The anon key is meant to be public; the database rules protect the data.
2. Create a GitHub repository, for example `cs-quiz`. Upload every file except the `supabase` folder.
3. In the repository, go to **Settings → Pages**, choose **Deploy from branch: main / root**, and save.
   Your site will be at `https://<username>.github.io/cs-quiz/`.
4. Back in Supabase, open **Authentication → URL Configuration**:
   - **Site URL:** `https://<username>.github.io/cs-quiz/`
   - **Redirect URLs:** add `https://<username>.github.io/cs-quiz/**`
5. Test it:
   - The admin page is at `…/cs-quiz/admin.html`.
   - The student page is at `…/cs-quiz/`.

## 4. Before each quiz (admin page)
1. **Exams & times:** create the exam. Set the duration, the number of questions per student, the number of warnings that close the exam (3), and what the grade is out of. Then set each section's date and time.
2. **Question bank:** download the template, fill it in Excel, and upload it. Add more questions than each student gets, for example 30 in the bank and 10 per student, so students get different exams.
3. Tick **Published** when you're ready.

Students open the site, sign in, and see **Start exam** only during their section's time.

## 5. During and after
- **Live & results** refreshes every 10 seconds. It shows who started, who finished, warnings, and grades.
  - Click a warnings number to see the activity log.
  - **End now** finishes a stuck attempt.
  - **Allow retake** deletes an attempt so the student can start again, for example after a real technical problem.
- **Export:**
  1. Choose your grades sheet (`Computer_Science_Fundamentals_Grades_26-27.xlsx`).
  2. Pick the column (M, Q1, Q2, …).
  3. Click **Fill grades & download**. You get a copy of your sheet with the grades filled in by student ID.

## Rules
| Rule | How it works |
|---|---|
| Who can enter | A Google account on `@fa-hists.edu.eg` whose ID (the part before @) is on the list. Everyone else is refused. |
| Section time | Students can start only inside their section's window. If they start late, the exam still ends when the window ends. |
| No section (37 students) | They can take it once, at any time (or within the "no section" window if you set one). |
| One attempt | Enforced by the database. Opening the exam on a second device locks out the first one. |
| Timer | Kept on the server. Answers sent after the deadline are rejected, and unfinished exams are graded automatically. |
| Warnings | These count as warnings: leaving the tab or app, the window losing focus (including the Windows Snipping Tool), exiting full screen, the Print Screen key, and reloading or reopening the exam. One action counts once. The exam closes at the limit and is graded as it stands. |
| Random questions | Each student gets N questions from the bank in random order, with the options shuffled (except True/False). |
| Watermark | The student's name and ID appear faintly across the exam, so a leaked photo shows who took it. |
| Grading | Single and True/False questions need the right option. Multi-answer questions need exactly all the correct options. The grade is scaled to "out of". |

**Limits to know:**
- **Phones:** a website can't detect a screenshot taken with the phone's buttons, or a photo taken with another phone. Random questions, one question at a time, the short timer, and the watermark make those screenshots much less useful.
- **iPhone:** iPhones don't allow web pages to go full screen, so only the "left the page" rule applies there.
- **Supabase free plan:** a project with no activity for 7 days is paused. Open the Supabase dashboard and click **Resume**; your data is kept.

## Next term
In **Students → Replace the list**, select the new grades sheet together with all the section files. The site reads the section numbers from "اسم السكشن: سكشن N".
