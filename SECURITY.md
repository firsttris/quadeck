# Security

## Reporting a problem

Please do not open a public issue for a security problem. Report it privately on GitHub:
[Report a vulnerability](https://github.com/firsttris/quadeck/security/advisories/new) (the *Security* tab
of the repository). Only the maintainers see it.

It helps to know:

- the version (`quadeck version`) and the distribution (`quadeck doctor`)
- what someone can do with it, and what they need first: network access, a login, the unlock, an account on
  the server
- the steps to see it happen

Fixes come as a new release; the advisory is published with it and names you, if you like.

## Which versions get fixes

The latest release. Quadeck updates itself under *Updates* or with `sudo quadeck update`.

## How Quadeck is built

What runs as root, how the unlock works and what the web app may do is described in
[Security](https://firsttris.github.io/quadeck/security.html). Quadeck is made for a home network; a server
that offers it to the internet without a VPN or a proxy with its own login is outside of what it is
meant for, but problems that need no login are of interest all the same.
