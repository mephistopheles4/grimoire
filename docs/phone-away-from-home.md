# Brigade on your phone, away from home

With [Tailscale](https://tailscale.com/) on your computer and your phone, you can open Brigade and talk to it from
anywhere. You don't set up your router, buy a domain or renew a certificate, and the phone's browser shows no warning.

Tailscale is a free app that joins your own devices into a private network. It is made by another company, and you need an account there.
The [free plan](https://tailscale.com/pricing) covers up to 6 people and is for non-commercial use only. A company pays.

At home nothing changes. The link for your home network, or for your own VPN into it, works beside this one.

<!-- START doctoc generated TOC please keep comment here to allow auto update -->
<!-- DON'T EDIT THIS SECTION, INSTEAD RE-RUN doctoc TO UPDATE -->

- [Set it up](#set-it-up)
- [Each time you use it](#each-time-you-use-it)
- [When something is wrong](#when-something-is-wrong)
- [The one-time command on Linux and some Macs](#the-one-time-command-on-linux-and-some-macs)
- [Let a friend's phone in](#let-a-friends-phone-in)
  - [Share the room and nothing else](#share-the-room-and-nothing-else)
- [If you lose a phone](#if-you-lose-a-phone)
- [Rename the computer](#rename-the-computer)
- [Stop using it](#stop-using-it)
- [Who can reach it](#who-can-reach-it)
- [What nobody has tried yet](#what-nobody-has-tried-yet)

<!-- END doctoc -->

## Set it up

You do this once.

1. **Install Tailscale** on the computer and on the phone, from [its download page](https://tailscale.com/download). Sign in to the
   same account on both. On a Mac, Tailscale [recommends](https://tailscale.com/docs/install/mac) the app from its own site over the one from the App Store.
2. **Look at your computer's name in Tailscale.** The next step makes it public for good, together with your network's name. If it
   says something you want to keep private, [rename the computer](https://tailscale.com/kb/1098/machine-names) first.
3. **On the computer, open the Brigade page or the voice page.** Press **Phone room**, or the QR button on the voice page, and turn the room on.
4. **Press Use away from home.** The popup shows the name. Press **Use this name** if you agree.
5. **If Tailscale asks for an OK,** the popup shows a link to Tailscale's own page. Press **Enable** there and come back.
6. **Wait for the code.** The first time takes up to a minute.
7. **On the phone, turn Tailscale on,** scan the code and press **Join**.

The phone stays joined until you press **Remove** in its row, or until it goes unused for 90 days. A phone that joined at home joins
once more over Tailscale, because its browser sees a new address.

You can also [put Brigade on the phone's home screen](../skills/incantation/README.md#multiplayer-voice). With this link it can be
installed as an app.

## Each time you use it

- **Turn Tailscale on on the phone.** A phone [runs one VPN at a time](https://tailscale.com/kb/1105/other-vpns), so Tailscale takes the place of
  any other while it is on.
- **Leave the computer awake,** with the room on and a chat open. Brigade ends ten minutes after the last chat closes.
- **Never go past a certificate warning on this link.** It never shows one by itself. If one comes, close it and turn Tailscale on.

In a Claude Code chat you can ask for the link from anywhere: type `/incantation phone link` for the voice page, or `/brigade` over
Remote Control for the Brigade page. The link is then in the chat, so your model's provider and claude.ai get it.

After a restart of Grimoire a room that was on comes back by itself over Tailscale. On a Mac or Linux the link at home stays closed until you press **Open at home** in the popup.

## When something is wrong

Look in the popup first. It names the problem and the next step, and goes on by itself once that is done.

| The phone or the popup says | What to do |
|---|---|
| The phone's browser can't reach the page | Turn Tailscale on on the phone. If it is on, the computer may be asleep, the room off, or no chat open for ten minutes |
| Tailscale is signed out | Open Tailscale on the computer and sign in. Tailscale asks for a new sign-in [every 180 days](https://tailscale.com/kb/1028/key-expiry) unless you change that, on the phone too |
| Another Tailscale route uses port 47613 | End that route, or set another `phonePort` in `settings.json` in `~/.grimoire/brigade-service`. The link at home moves too, so phones that joined there join again |
| Tailscale can open this port to the internet | You have set `phonePort` to 8443 or 10000. Set another one |
| Tailscale took the link, but it doesn't open from this computer | Try it on the phone anyway. If it doesn't open there either, update Tailscale and restart it |
| Tailscale takes this from an administrator only | See [the one-time command](#the-one-time-command-on-linux-and-some-macs) |

## The one-time command on Linux and some Macs

On Linux, and on a Mac account that is no administrator, Tailscale takes changes only from an administrator. The popup then shows one
command to run once in a terminal, with your account's name in it and a **Copy** button:

```sh
sudo tailscale set --operator=YOU
```

**After it, every program you run can change Tailscale's settings on this computer.** To take that back, run:

```sh
sudo tailscale set --operator=
```

After that Brigade can't open the Tailscale link the next time, until you run the first command again. On a Mac without a `tailscale`
command, write the app's full path in its place, in quotes: `"/Applications/Tailscale.app/Contents/MacOS/Tailscale"`.

## Let a friend's phone in

**At home,** give them the link at home. They need no Tailscale.

**Away from home,** [share this one computer with them](https://tailscale.com/kb/1084/sharing) in Tailscale:

1. On Tailscale's site open **Machines**, find this computer, choose **Share** and send the invite.
2. They need a Tailscale account of their own, and accept the invite.
3. Send them the link from the popup. They turn Tailscale on, open it and press **Join**.

Whoever joins the room can do everything you can, on your computer too. Do this only with somebody you trust that far.

Don't add them to your own Tailscale network instead: that can open your other devices to them too.

**To end it,** press **Remove** in their row in the popup. Then choose **Share** on this computer on Tailscale's site again, and **Revoke invite**.

### Share the room and nothing else

A share can also open the computer's other open ports to your friend, such as a shared folder. You can narrow it to the room. Tailscale's
rules [only add access](https://tailscale.com/docs/reference/syntax/grants), so one more rule narrows nothing: the first rule has to change as well.

A new network has [one rule](https://tailscale.com/docs/reference/examples/acls) that lets everything reach everything. If yours still has only that one,
open [**Access controls**](https://console.tailscale.com/admin/acls) on Tailscale's site and put these two in place of what stands in `"acls"`:

```json
{
  "acls": [
    { "action": "accept", "src": ["autogroup:member"], "dst": ["*:*"] },
    { "action": "accept", "src": ["autogroup:shared"], "dst": ["*:47613"] }
  ]
}
```

The first keeps your own devices as they are. The second lets people you share with reach the room's port alone; if you set another `phonePort`, write that one. Leave the file's other parts, such
as `"ssh"`, as they stand. If you have rules of your own, or devices with tags, don't paste this: it would cut off what they allow.

## If you lose a phone

A lost, unlocked phone that joined can reach Brigade from anywhere until you remove it **in Brigade**:

- **On a Brigade or voice page,** press **Remove** in its row in the popup. Remove any row you don't know too.
- **From any browser,** in a Claude Code chat over Remote Control: type `/incantation phones`, then
  `/incantation phone disconnect <number>`.

[Removing the phone on Tailscale's site](https://tailscale.com/docs/features/access-control/device-management/how-to/remove) is worth doing
too, but it isn't enough: somebody who signs in to Tailscale again on that phone is back.

## Rename the computer

1. Turn the phone room off.
2. [Rename the computer](https://tailscale.com/kb/1098/machine-names) on Tailscale's site.
3. Turn the room on. The popup asks about the new name, because that becomes public too.
4. Join again on each phone, and remove the old rows.

Turn the room off first, because Brigade may take up to an hour to notice a new name. Until then, a phone that joined can still come in by the old one.

## Stop using it

Press **Stop using Tailscale** in the popup. The link closes at once, and the link at home stays as it was. If you ran
[the one-time command](#the-one-time-command-on-linux-and-some-macs), take that back too.

Some things stay:

- **The computer's name and your network's name stay public.** Tailscale writes them into
  [a public list of certificates](https://tailscale.com/kb/1153/enabling-https), and nobody can take them out. The name lets nobody in.
- **The phones stay in the list,** for the next time. **Remove** takes one out. **Erase** takes them all, with the link at home.
- **Tailscale keeps its certificate** for this computer.
- **Other plain web pages under this computer's full Tailscale name** (`http://`, not `https://`) don't open in the browser of a phone that joined, for
  90 days after its last visit to Brigade. They still open by the computer's short name.

## Who can reach it

- **The join code is the gate.** Every device in your Tailscale network can open the join page, unless your rules there say otherwise. Nobody
  gets further without the code. In a company's network, that is everybody's devices.
- **It is never open to the internet.** Brigade doesn't use Funnel, the part of Tailscale that does that.
- **Whoever gets into your Tailscale account can pose as Brigade to your phone,** and then do what you can. Turn on two-step sign-in for the account you sign in to Tailscale with. If
  somebody did get in, secure the account, remove the devices you don't know there, and press **Erase** in the popup.
- **What others learn.** Tailscale knows your devices, their names and when they connect, but not what is said. Chrome probably
  sends the link's address to Google when it installs the app.

## What nobody has tried yet

Only automated tests have run, with a stand-in for Tailscale. Nobody has yet tried:

- the whole way on a real phone;
- a Mac or a Linux computer;
- an iPhone;
- a friend's phone through sharing, and the narrower rules above;
- installing Brigade as an app over this link;
- Tailscale's own page that asks for an OK.

If you try one, a report is welcome as a [GitHub issue](https://github.com/mephistopheles4/grimoire/issues). Leave out the link and the
computer's name.
