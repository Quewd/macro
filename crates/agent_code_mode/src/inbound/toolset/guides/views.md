# Presenting views

Present a view with `await execution.views.present(view)` to show the user what a program made, changed or found. It is checked and drawn at once while main continues; nothing is saved and nothing comes back. A view that does not match the schema below throws with what to fix: fix it and present the whole view again. When to present a view, and how each widget reads, are in the schema's descriptions.
