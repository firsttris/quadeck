// The public half of the key Quadeck's releases are signed with (minisign). The secret half is
// the GitHub secret MINISIGN_SECRET_KEY of the release workflow and is nowhere else.
// Changing it means: a new key pair, this line, the same line in install.sh, the secret.
export const RELEASE_PUBLIC_KEY = ''
