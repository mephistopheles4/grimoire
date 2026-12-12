# Incantation installs on the owner's press in the page

Recorded in GRIM-374 from spec 0054, still in force.

**The need.** Setting voice up took a chat that ran the install steps and asked
for a spoken or typed yes. The owner wanted to see what is fetched, pick the
hearing, mic and voice, and say yes in one place.

**Decision.** Voice is set up in the voice page, by a wizard of hearing,
download, mic and voice. Its Install press is the owner's yes for the
runtime's download, and Play on a voice that is not on disk is the yes for that
one file. A heard turn never starts a download. The page shows each part's size
and the time it takes, and no host. The installer sends no cookie, token or
credential, the models come ungated from their own pinned repositories, and
grimoire ships no model file or voice sample. While voice is on, the wizard
opens neither the mic nor the speaker.

**What it costs.** Setup needs a page that can show the wizard: the chat alone
no longer installs. A person can still run the setup's commands in a terminal.

**Alternatives.** A yes in the chat could come from a heard turn, which is
weaker than a press. A sign-in to a model host would add an account to keep.
