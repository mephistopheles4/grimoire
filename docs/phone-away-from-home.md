# Brigade on your phone, away from home

With [Tailscale](https://tailscale.com/) on your computer and your phone, you can open Brigade and talk to it from
anywhere. You don't set up your router, buy a domain or renew a certificate, and the phone's browser shows no warning.

Tailscale is a free app that joins your own devices into a private network. It is made by another company, and you need an account there.
The [free plan](https://tailscale.com/pricing) covers up to 6 people and is for non-commercial use only. A company pays.

At home nothing changes. The link for your home network, or for your own VPN into it, works beside this one.

<!-- START doctoc generated TOC please keep comment here to allow auto update -->
<!-- DON'T EDIT THIS SECTION, INSTEAD RE-RUN doctoc TO UPDATE -->

- [Before you start](#before-you-start)
- [Set it up](#set-it-up)
- [Each time you use it](#each-time-you-use-it)
- [When something is wrong](#when-something-is-wrong)
  - [Change the room's port](#change-the-rooms-port)
- [The one-time command on Linux and some Macs](#the-one-time-command-on-linux-and-some-macs)
- [Let a friend's phone in](#let-a-friends-phone-in)
  - [Share the room and nothing else](#share-the-room-and-nothing-else)
- [If you lose a phone](#if-you-lose-a-phone)
- [Rename the computer](#rename-the-computer)
- [Stop using it](#stop-using-it)
- [Who can reach it](#who-can-reach-it)
- [What nobody has tried yet](#what-nobody-has-tried-yet)

<!-- END doctoc -->

## Before you start

- **Whoever joins can do everything you can,** commands on your computer included. **Remote** opens a room on your computer, and the code in its popup is what lets a phone join, so
  show it only to people you trust that far.
- **Your computer's name in Tailscale becomes public for good,** and your network's name with it. Tailscale writes both into
  [a public list of certificates](https://tailscale.com/kb/1153/enabling-https), and nobody can take them out. The names let nobody in.
- **It has been tried once,** with a Windows computer and an Android phone. [What is untried](#what-nobody-has-tried-yet) is listed at the end.

## Set it up

You do this once.

1. **Install Tailscale** on the computer and on the phone, from [its download page](https://tailscale.com/download). Sign in to the
   same account on both. On a Mac, Tailscale [recommends](https://tailscale.com/docs/install/mac) the app from its own site over the one from the App Store.
2. **Look at your computer's name** under **Machines** on [Tailscale's site](https://login.tailscale.com/admin/machines). Step 4 makes it public. If it
   says something you want to keep private, [rename the computer](https://tailscale.com/kb/1098/machine-names) first.
3. **On the computer, open the [Brigade page](brigade-page.md#the-brigade-page) in your browser.** In Claude Code, type `/brigade browser`. Press **Remote**
   and turn the room on. The voice page has the same popup, behind its QR button.
4. **Press Use away from home.** The popup shows the name. Press **Use this name** if you agree.
5. **If Tailscale asks for an OK,** the popup shows a link to Tailscale's own page. Press **Enable** there and come back.
6. **Wait for the code.** The first time takes up to a minute.
7. **On the phone, turn Tailscale on,** scan the code and press **Join**.

From now on the popup shows this link, which works at home too. The home link is behind the line **Someone here without Tailscale?**

The phone stays joined until you press **Remove** in its row, or until it goes unused for 90 days. A phone that joined at home joins
once more over Tailscale, because its browser sees a new address. It then has two rows in the popup,
such as "Pixel 8, over Tailscale" and "Pixel 8, at home". While every phone came over Tailscale, the rows don't say so.

You can also [put Brigade on the phone's home screen](../skills/incantation/README.md#remote). With this link the phone should
offer to install it as an app.

## Each time you use it

- **Turn Tailscale on on the phone.** A phone [runs one VPN at a time](https://tailscale.com/kb/1105/other-vpns), so Tailscale takes the place of
  any other while it is on.
- **Leave the computer awake,** with the room on and a chat open. Brigade ends ten minutes after the last chat closes.
- **Never go past a certificate warning on this link.** It should never show one. If one comes, close the page and turn Tailscale on.

You can also ask for the link from anywhere in a Claude Code chat that you have open on your phone through Claude's Remote Control, Claude Code's own way to
follow a chat from another device. Type `/incantation phone link` for the voice page, or `/brigade` for the Brigade page. The link is then in the chat, so your model's
provider and claude.ai get it.

After a restart of Grimoire, a room that was on in Claude Code comes back by itself over Tailscale. On a Mac or Linux the link at home stays closed until you
press **Someone here without Tailscale?** in the popup, then **Open at home**. In Codex and Antigravity you turn the room on again.

Your yes to Tailscale counts for Claude Code, Codex and Antigravity together, and so does **Stop using Tailscale**. Each app has its own switch for the room,
though, and only one room is open at a time. So turning the room off in one app can let another app's room open. To have none open, turn it off in each.

## When something is wrong

Look in the popup first. It names the problem and the next step, and goes on by itself once that is done. After five
minutes it stops looking: press **Try again**.

| The phone or the popup says | What to do |
|---|---|
| The phone's browser can't reach the page | Turn Tailscale on on the phone. If it is on, the computer may be asleep, the room off, or no chat open for ten minutes |
| Tailscale is signed out | Open Tailscale on the computer and sign in. Tailscale asks for a new sign-in [every 180 days](https://tailscale.com/kb/1028/key-expiry) unless you change that, on the phone too |
| Another Tailscale route uses the room's port | If you set that route up yourself, end it. Else [change the room's port](#change-the-rooms-port) |
| Tailscale can open the room's port to the internet | Your settings have port 8443 or 10000 for the room. [Change it](#change-the-rooms-port) |
| Tailscale takes this from an administrator only | See [the one-time command](#the-one-time-command-on-linux-and-some-macs) |

### Change the room's port

1. Open `settings.json` in the folder `.grimoire/brigade-service` in your home folder. Make the file if there is none.
2. Add `phonePort` beside what is there: `{ "phonePort": 47614 }`. Don't take 8443 or 10000.
3. Close every chat and wait ten minutes, so that Brigade ends. It reads the file when it starts again.

The link at home moves too, so every phone joins again.

## The one-time command on Linux and some Macs

On Linux, and on a Mac account that is no administrator, Tailscale takes changes only from an administrator. The popup then shows one
command to run once in a terminal, with your account's name in it and a **Copy** button. **After it, every program you run can change Tailscale's
settings on this computer,** until you take it back.

On such a Mac, ask an administrator to run it from their account, with your account's name in it. If the Mac has no `tailscale` command, the app's full
path stands in its place, in quotes: `"/Applications/Tailscale.app/Contents/MacOS/Tailscale"`.

```sh
sudo tailscale set --operator=YOU
```

To take it back, run this the same way:

```sh
sudo tailscale set --operator=
```

After that Brigade can't open the Tailscale link the next time, until the first command is run again.

## Let a friend's phone in

**At home,** press **Someone here without Tailscale?** in the popup and give them that link. They need no Tailscale.

**Away from home,** you can [share this one computer with them](https://tailscale.com/kb/1084/sharing) in Tailscale. Know this first:

- Whoever joins the room can do everything you can, on your computer too. The lists there show the titles of your open chats.
- A share can also open the computer's other open ports to them, such as a shared folder. [Narrow it](#share-the-room-and-nothing-else) before you send
  the invite.

Then:

1. On Tailscale's site open **Machines**, find this computer, choose **Share** and send the invite.
2. They need a Tailscale account of their own, and accept the invite.
3. Send them the link from the popup. They turn Tailscale on, open it and press **Join**.

Don't add them to your own Tailscale network instead: that can open your other devices to them too.

**To end it,** press **Remove** in each of their rows in the popup. Then choose **Share** on this computer on Tailscale's site again, and **Revoke invite**.

### Share the room and nothing else

Tailscale's rules [only add access](https://tailscale.com/docs/reference/syntax/grants), so one more rule narrows nothing: the rule that lets everything
reach everything has to go. **Nobody has tried these rules yet.** They follow Tailscale's own pages.

Open [**Access controls**](https://console.tailscale.com/admin/acls) on Tailscale's site and keep a copy of what is there. In a network whose
rules nobody changed, one line lets everything reach everything. It has one of two forms. Find yours, and put the two lines in its place. Leave the rest of
the file as it is.

**In the part [`"grants"`](https://tailscale.com/docs/reference/examples/grants)** the line is `{ "src": ["*"], "dst": ["*"], "ip": ["*"] }`. Put in its place:

```json
{ "src": ["autogroup:member"], "dst": ["*"], "ip": ["*"] },
{ "src": ["autogroup:shared"], "dst": ["*"], "ip": ["tcp:47613"] }
```

**In the part [`"acls"`](https://tailscale.com/docs/reference/examples/acls)** the line is `{ "action": "accept", "src": ["*"], "dst": ["*:*"] }`. Put in its place:

```json
{ "action": "accept", "src": ["autogroup:member"], "dst": ["*:*"] },
{ "action": "accept", "src": ["autogroup:shared"], "dst": ["*:47613"] }
```

Then save the file. The first line keeps your own devices as they are. The second lets people you share with reach the room's port alone; if you changed the port, write
that one.

**Stop if your file looks different:** it has other rules, both parts or neither, or you use devices with tags. These lines then don't fit. Tailscale
[adds up both parts](https://tailscale.com/docs/features/access-control/grants/grants-explained), so as long as a rule with `"src": ["*"]` stays anywhere, a friend can reach what that rule opens.
Don't send the invite until somebody who knows Tailscale's rules has narrowed the share. At home your friend can join without it.

## If you lose a phone

A lost, unlocked phone that joined can reach Brigade from anywhere until you remove it **in Brigade**:

- **On a Brigade or voice page,** press **Remove** in each of its rows in the popup. A phone that joined at home and over Tailscale has two. Remove any row
  you don't know too.
- **From any browser,** in a Claude Code chat through Claude's Remote Control: type `/incantation phones`, then
  `/incantation phone disconnect <number>` for each of its rows. Type `/incantation phones` again in between, since the numbers change.

[Removing the phone on Tailscale's site](https://tailscale.com/docs/features/access-control/device-management/how-to/remove) is worth doing
too, but it isn't enough: somebody who signs in to Tailscale again on that phone is back.

## Rename the computer

1. Turn the room off.
2. [Rename the computer](https://tailscale.com/kb/1098/machine-names) on Tailscale's site.
3. Turn the room on and open the popup. It asks about the new name, because that becomes public too.
4. Press **Remove** on each phone that came over Tailscale, then join again on it. On Windows a row that says "at home" stays good.
   On a Mac or Linux step 1 took those rows out, so join again at home too, if you use that link.

Turn the room off first, because Brigade may take up to an hour to notice a new name. Until then, a phone that joined can still come in by the old one.

## Stop using it

With the room on, press **About this room** in the popup, then **Stop using Tailscale**. If Tailscale is in trouble, the button is beside what the popup says about it. The link closes at once, and the link at home stays as it was. Then take back what else you did:

- [the one-time command](#the-one-time-command-on-linux-and-some-macs), if you ran it;
- each share, with **Revoke invite**, and the rules, with the copy you kept;
- Tailscale itself, on both devices, if you use it for nothing else.

Some things stay:

- **The computer's name and your network's name stay public.**
- **The phones stay in the list,** for the next time. **Remove** takes one out. To take out all of them, open **About this room** in the popup and press
  **Erase phones, names and certificate**. That also turns the room off.
- **Other plain web pages under this computer's full Tailscale name** (`http://`, not `https://`) don't open in any browser that has opened Brigade's
  Tailscale link, joined or not, for 90 days after its last visit. They still open by the computer's short name.

## Who can reach it

- **The join code is the gate.** Every device in your Tailscale network can open the join page, unless your rules there say otherwise. Nobody
  gets further without the code. In a company's network, that is everybody's devices.
- **It is never open to the internet.** Brigade doesn't use Funnel, the part of Tailscale that does that.
- **Whoever gets into your Tailscale account can pose as Brigade to your phone,** and then do what you can. Turn on two-step sign-in for the account you sign in to Tailscale with. If
  somebody did get in, secure the account, remove the devices you don't know there, and erase the room as [above](#stop-using-it).
- **What others learn.** Tailscale knows your devices, their names and when they connect, but not what is said. The Codex or Antigravity app gets the link
  when its own window shows the popup. Chrome probably sends the link's address to Google when it installs the app.

## What nobody has tried yet

On 30 December 2026 a Windows 11 computer and an Android phone with Chrome, on mobile data, went the whole way: Tailscale's page that asks
for an OK, joining with no certificate warning, a message and its answer, a restart of Grimoire, and turning the room off. Voice carried
a test sound both ways, with the phone muted. That was a test copy, a little older than this version. Nobody has yet tried:

- talking and listening by ear over this link;
- the link at home and this one open together;
- a Mac or a Linux computer;
- an iPhone;
- a friend's phone through sharing, and the rules that narrow it;
- installing Brigade as an app over this link;
- what happens when your sign-in to Tailscale runs out.

If you try one, a report is welcome as a [GitHub issue](https://github.com/mephistopheles4/grimoire/issues). Leave out the link and the
computer's name.
