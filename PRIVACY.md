# Privacy

RiftAtlas Stats+ keeps everything in your own browser (`chrome.storage.local`). It has no server, no analytics,
no accounts and sends nothing anywhere.

**What it reads, on play.riftatlas.com only**
- The live match connection the site already opens: who goes first, the cards that enter your hand, the cards played
  (public information), and whether you are seated as a player or only spectating.
- The site's own responses for your game history and your saved-deck list.
- One localStorage entry the lobby keeps: which saved deck you have selected.

**What it never reads or stores**
- Request bodies, headers, cookies, login tokens or passwords.
- Anything about your opponent beyond their name, legend and the cards they played.
- Games you only watched as a spectator.

**Your data**
- *Data tab -> Export JSON / CSV* saves a copy to your computer.
- *Data tab -> Delete all data*, or removing the extension, erases everything.

Unofficial and open source (MIT). Not affiliated with RiftAtlas or Riot Games.
