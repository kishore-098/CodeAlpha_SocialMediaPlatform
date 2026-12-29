# CodeAlpha_SocialMediaPlatform — PulseFeed

Full Stack Development **Task 2** for the **CodeAlpha** internship.

A full-stack mini social media platform built with **HTML, CSS, JavaScript**, **Express.js (Node.js)**, and **SQLite (`node:sqlite`)**.

## Features
- **Authentication**: Register, sign in, and log out with salted `scrypt` password hashing and DB-backed sessions.
- **User Profiles**: Cover banner, avatar initials, bio, location, website, editable profile modal, post/follower/following counts, and tabs for Posts, Liked Posts, Followers, and Following.
- **Posts & Comments**: Create posts up to 500 characters with optional topic tags, `#hashtags`, and colored card themes; expand comments to reply or delete your own comments/posts.
- **Like & Follow System**: Instant like/unlike toggles, follow/unfollow buttons across feeds, profiles, and "Who to Follow" suggestions.
- **Feeds & Discovery**: Switch between **For You** and **Following** feeds, search posts/users, click **Trending Topics** hashtags, and view **Recent Activity** notifications (likes, comments, follows).

## Demo Credentials
- `maya@pulsefeed.demo` / `Demo@1234`
- Also seeded: `rohan@pulsefeed.demo`, `elena@pulsefeed.demo`, `marcus@pulsefeed.demo` (same password)

## Quick Start
> Requires Node.js `>= 22.13.0` (built-in `node:sqlite`).

```bash
npm install
npm start
```
Open `http://localhost:3002` in your browser. The SQLite database (`data/social.db`) is auto-created and seeded on first run.

## Project Structure
```text
CodeAlpha_SocialMediaPlatform/
├── db.js              # SQLite schema (users, posts, comments, likes, follows)
├── server.js          # Express REST API
├── package.json
└── public/
    ├── index.html     # Home / Following feed & composer
    ├── profile.html   # User profile & edit modal
    ├── login.html     # Sign in / Register
    ├── app.js         # Shared UI & API helpers
    └── styles.css     # Responsive 3-column layout
```
