# Changelog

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
