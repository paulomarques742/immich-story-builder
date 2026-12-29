# Changelog

## 2.1.0

**New**

- The app is now in English as well as Portuguese. It follows the browser, and there is a switch on the sign-in, story and group pages and in the account menu
- Server messages and notifications use the language of the person who receives them
- `DEFAULT_LANG` sets the language of link previews, and of the app for browsers in any other language. The default is English; set it to `pt` to keep link previews in Portuguese

## 2.0.0

A complete rewrite. Databases from version 1 are converted when it starts, and a copy of the original is kept.

**New**

- An editor designed for phones first, with autosave, undo and offline drafts
- Seven layout themes, ten palettes and your own colours. The themes from version 1 are now palettes
- Maps that follow the photos in the story, merge nearby points and open the photos of each place
- Search by person or theme across all the stories in a group
- Stories and groups can be installed as apps and notify visitors about new photos
- New album photos can be added to a story automatically
- Guest uploads are sent in small parts, which are tried again when the network fails
- A disk cache for images

**Changed**

- One container instead of two. It listens on port 3350 by default
- The minimum for development is Node 22.18
- Comments and likes made in version 1 are kept, but everybody has to sign in again

**Removed**

- Automatic layout with Gemini, and its settings
- The Google Cloud Run deployment files
