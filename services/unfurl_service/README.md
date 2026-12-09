# Unfurling Service

To run locally:

```
just run
```

To test:

```
just test
```

To unfurl:

First, make sure the serve is running with something like `just run`, then:

```
$ just unfurl https://quewd.com
{
  "url": "https://quewd.com",
  "title": "Quewd | Home",
  "description": "Quewd - the next generation productivity suite",
  "image_url": "https://quewd.com/logo.png",
  "favicon_url": "https://quewd.com/favicon.ico"
}
```

Build the docker image:

```
just docker-build
```

Run the docker image:

```
just docker-run
```
