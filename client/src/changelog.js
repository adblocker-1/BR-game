// Changelog fürs Menü („What's new“). Seit 1.37.0 auf Englisch.
//
// So pflegst du es: Für jede neue Version oben einen Eintrag einfügen, der
// neueste steht immer zuerst. `version` muss zur Version in package.json passen
// (ein Test prüft das). `type` ist 'neu', 'besser' oder 'fix'.

export const CHANGELOG = [
  {
    version: '1.53.0',
    date: '2026-12-19',
    title: 'Clans, custom games, watching friends and highlight clips',
    changes: [
      { type: 'neu', text: 'Clans: found a clan with a tag of 2–5 letters (like [KUMO]) and a name, or join one with an invite. The tag is shown in front of every member’s name in lobbies, on name tags and on the scoreboard. Clans have up to 30 members, a leader, officers who can invite and remove members, and their own clan chat that keeps the last 50 messages. Clan messages also show up in the match chat.' },
      { type: 'neu', text: 'Clan leaderboard: every match a member plays earns clan points (win 20, top 10 % 10, top 25 % 6, upper half 3, otherwise 1, plus 2 per elimination). The best clans are in the Clan menu and in a new “Clans” tab of the leaderboard.' },
      { type: 'neu', text: 'Custom games: the host of a private lobby can change the rules under “Custom rules”: zone speed (slow, normal, fast, blitz), which weapon types drop, AI opponents on or off and airdrops on or off. Custom games are never Ranked, and matches with changed rules give no XP, quests, leaderboard or clan points.' },
      { type: 'neu', text: 'Tournaments: set 2, 3 or 5 rounds in a private lobby. Every round gives points for the placement (12, 9, 7, 5, 4, then 2 and 1) plus 1 per elimination, the table is shown in the lobby and after every round, and “Play again” starts the next round with the same code and rules.' },
      { type: 'neu', text: 'Watch your friends live: in the friend list, press “Watch” next to a friend who is in a match. You see exactly what they see while they are alive, after that you can switch between the remaining players (N or click).' },
      { type: 'neu', text: 'Highlight clips: after a win you get a highlight of up to 25 seconds from the replay, picked around your eliminations and the winning moment. Watch it, copy a link anyone can open, or save it as a video file (recorded in your browser, with sound). Your last win is also at the top of the Replays menu.' },
      { type: 'besser', text: '“Play again” in a private lobby now keeps the map, mode, event and rules the host chose, and works right away even while others are still on the results screen.' },
    ],
  },
  {
    version: '1.49.1',
    date: '2026-12-19',
    title: 'Replays show shield domes and radio towers',
    changes: [
      { type: 'fix', text: 'Replays now show shield domes and used radio towers, like in the live match.' },
    ],
  },
  {
    version: '1.49.0',
    date: '2026-12-19',
    title: 'Replays, anti-cheat, controller support and free key bindings',
    changes: [
      { type: 'neu', text: 'Replays: every match is recorded. After the match press “Watch replay”, or open the new Replays button in the main menu to find your matches of the last 14 days. Play, pause, jump to any moment, watch at ¼× up to 8× speed, follow any player in first person or fly around with a free camera.' },
      { type: 'neu', text: 'Share a replay with one click: “Share” copies a link that anyone can open in the browser, and you can download the replay file and open it again later.' },
      { type: 'neu', text: 'Controller support: play with an Xbox, PlayStation or other controller. Left stick moves (click it to sprint), right stick looks around, RT shoots, LT aims, RB switches weapons, LB uses your character ability, Menu pauses. Menus work with the D-pad and A/B, the controller vibrates when you shoot or get hit, and all key hints switch to controller buttons.' },
      { type: 'besser', text: 'Key bindings: every action now has a column for a controller button next to the two keys, and you can bind “previous weapon” and “next weapon”. Settings › Keys also has look speed, invert up/down and vibration for the controller.' },
      { type: 'neu', text: 'Anti-cheat on the server: players who send more inputs than possible (speed hacks) are removed from the match. Players with an impossible hit rate, headshot rate or aim that snaps onto targets are flagged: the match does not count for them, and two signs together remove them.' },
    ],
  },
  {
    version: '1.48.0',
    date: '2026-12-19',
    title: 'Weekend events and daily quests',
    changes: [
      { type: 'neu', text: 'Weekend events: every weekend from Friday 18:00 to Sunday 24:00 (German time) a special mode is on, one after the other. Turn on the event switch above the start buttons to play it in single player or multiplayer.' },
      { type: 'neu', text: 'Sniper Showdown: only sniper rifles and marksman rifles drop, and everyone lands with a sniper rifle. Rocket Mayhem: only Phoenix rocket launchers drop, everyone lands with one and ammo boxes hold rockets.' },
      { type: 'neu', text: 'Team Deathmatch: two teams of 8 in a small arena without the dragon. After an elimination you are back at your team’s start after 5 seconds with a fresh loadout, protected for 2 seconds or until you shoot. The first team to 40 eliminations wins, after 8 minutes the team with more eliminations wins. The score and the time are shown at the top right.' },
      { type: 'neu', text: 'Private lobbies can play every event at any time: the host picks it under “Event” in the lobby.' },
      { type: 'neu', text: 'Quests (new button at the top of the menu): signed-in players get 3 daily and 3 weekly quests, like eliminations, damage, top 10 finishes, headshots or eliminations with a weapon type. Each quest gives 250 to 2,000 XP as soon as it is done. Daily quests change at midnight, weekly quests on Monday.' },
      { type: 'besser', text: 'The results screen shows how far your quests moved in the match, and the recent matches in your profile show the event mode.' },
    ],
  },
  {
    version: '1.47.0',
    date: '2026-12-19',
    title: 'Ziplines, jump pads, radio towers and character abilities',
    changes: [
      { type: 'neu', text: 'Ziplines on every map: from towers and hilltops in Mountain Valley and Cherry Grove and from skyscraper roofs in Tokyo down to the street. Press E under the rope to grab it, you slide at 54 km/h in the direction you look (uphill too) and can shoot with one hand. Space jumps off, C lets go.' },
      { type: 'neu', text: 'Jump pads: glowing discs next to towers, buildings and hills throw you about 8 m into the air. You can double jump or open the parachute from there, and the landing never hurts.' },
      { type: 'neu', text: 'Radio towers (Duo and Squad): if teammates are eliminated, go to a red and white radio tower, press E and stay still for 6 s. They come back by parachute over the tower with 60 % health and a pistol. Every player can be brought back once per match and every tower works once. AI teammates do this for you as well.' },
      { type: 'neu', text: 'Every character has an ability on V (change the key in Settings): Kaito dashes 8 m, Ren turns nearly invisible beyond 12 m for 5 s, Takeshi raises a dome that stops all bullets and rockets for 8 s, Aiko launches herself 7 m up, Yuna heals herself and teammates nearby by 30 and Hikari reveals enemies within 80 m to her team for 6 s. The character menu describes each ability, and the AI uses them too.' },
      { type: 'besser', text: 'The HUD shows your ability with its cooldown at the bottom left, and the minimap shows radio towers, ziplines and jump pads.' },
    ],
  },
  {
    version: '1.46.0',
    date: '2026-12-19',
    title: 'Backpacks and weapon attachments',
    changes: [
      { type: 'neu', text: 'Backpacks in three levels. Your backpack decides how much ammo and healing you can carry: without one you hold one pickup of reserve ammo per weapon, 5 bandages, 2 medkits and 2 shield potions. Level 1, 2 and 3 raise that to 1.5×, 2× and 3× the reserve and up to 12 bandages, 5 medkits and 8 potions. Better backpacks are picked up automatically and you can see them on other players’ backs.' },
      { type: 'neu', text: 'Weapon attachments: Red Dot Sight (pistol, revolver, shotgun), Holo Sight (shotgun, SMG, auto shotgun), 4x Scope (rifle, LMG), Suppressor (pistol, SMG, rifle, DMR, sniper) and Extended Mag (e.g. rifle 30 → 40, LMG 45 → 60, SMG 30 → 45). Sights change the zoom and make aiming 15 % steadier.' },
      { type: 'neu', text: 'Suppressed shots are much quieter (heard at about a third of the distance), show no muzzle flash and leave no tracer for other players.' },
      { type: 'neu', text: 'Attachments snap onto a fitting weapon with a free spot by themselves. To swap one, hold the weapon and press E next to the attachment; the old one drops. Attachments stay on the weapon when you drop it, and they show on the weapon card in the HUD.' },
      { type: 'besser', text: 'Ammo boxes and weapons on the ground only give as much ammo as your backpack holds; the rest stays on the ground. Healing items show how many fit (e.g. 3/5).' },
      { type: 'besser', text: 'Supply drops now also contain a level 3 backpack, and their weapon comes with every attachment that fits. Players drop their backpack when they are eliminated, and bots pick up backpacks and attachments too.' },
      { type: 'besser', text: 'Training ground: a row of all attachments behind the weapon racks, and you start with a level 3 backpack.' },
    ],
  },
  {
    version: '1.45.0',
    date: '2026-12-19',
    title: 'Ranked with an entry cost',
    changes: [
      { type: 'besser', text: 'Ranked now works with ranked points (RP) and an entry cost: every ranked match costs points when it starts, and the higher your tier, the more it costs (Bronze 0, Silver 12, Gold 24, Platinum 36, Diamond 48, Master 60). Leaving the match does not give them back.' },
      { type: 'neu', text: 'After a ranked match you get points for your placement (victory +100, top 3 +70, top 10 +40, top half +15, counted for 50 players and scaled for other sizes) and +5 per elimination, up to 10. A bad match now costs points and you can drop a tier.' },
      { type: 'neu', text: 'The ranked lobby shows what you will pay when the match starts, and during the match an RP field next to Alive and Kills shows the points of this match so far (entry, the placement you have already secured and your eliminations).' },
      { type: 'besser', text: 'The results screen shows the entry, placement and elimination points, the menu shows your entry cost, and the profile lists the entry for every tier.' },
    ],
  },
  {
    version: '1.44.1',
    date: '2026-12-19',
    title: 'Menu fits on smaller screens',
    changes: [
      { type: 'fix', text: 'On screens up to 900 pixels high the room code and the “+ Private lobby” button no longer slide under the links at the bottom. On low screens the map and mode cards get a bit smaller.' },
      { type: 'fix', text: 'Ranked is switched off for private lobbies: the “+ Private lobby” button is greyed out while Ranked is on, and joining from an invite or playing again in a private lobby never counts for Ranked.' },
    ],
  },
  {
    version: '1.44.0',
    date: '2026-12-19',
    title: 'Day and night, rain, snow, storm and a training ground',
    changes: [
      { type: 'neu', text: 'Every match now has its own time of day: day, early morning with a low sun, sunset with long shadows, or a moonlit night with stars. At night lanterns, windows and the neon signs of Tokyo light up.' },
      { type: 'neu', text: 'Weather: some matches are rainy with thunder and lightning, others are in thick fog where you see only about 100 m. The AI also sees less far at night and in bad weather. The match start tells you what to expect.' },
      { type: 'neu', text: 'Snow: flakes drift down, the ground, roofs and treetops turn white and the land goes quiet. Storm: heavy slanting rain, trees bend in the gusts, the wind howls and lightning strikes every few seconds.' },
      { type: 'neu', text: 'Training ground (new button in the main menu): a shooting range with targets from 10 to 150 m, moving and crouching targets, every weapon on racks behind you (common and legendary), infinite ammo and grenades, cover and a climbing tower. Targets stand up again after 3 s. You cannot die there and it does not count for the leaderboard.' },
      { type: 'neu', text: 'On the training ground a panel shows hits, accuracy, headshots, damage and your last hit with its distance. N switches the time of day, B the weather, K resets the numbers.' },
      { type: 'besser', text: 'Rain and snow are a single light-weight effect and fog hides far parts of the world earlier, so weather costs almost nothing on weak graphics chips.' },
    ],
  },
  {
    version: '1.43.0',
    date: '2026-12-19',
    title: 'Levels, skins, killcam and ranked',
    changes: [
      { type: 'neu', text: 'Levels: every match with an account gives XP for playing, kills, damage, revives, survival time and your placement. Level up to 100. The results screen shows what you earned.' },
      { type: 'neu', text: 'Achievements: 19 challenges like First Blood, Headhunter or Globetrotter. Some of them unlock special skins.' },
      { type: 'neu', text: 'Skins for characters and weapons: unlock new colours with your level or with achievements and pick them in the Skins studio. Other players see your skins in the match.' },
      { type: 'neu', text: 'Killcam: when you are knocked out you see the last 5 seconds through the eyes of the player who got you, with their weapon, HP and distance. Click or wait to go on. You can turn it off in the settings.' },
      { type: 'neu', text: 'Profile page for every player: matches, wins, K/D, damage, headshots, favourite weapon, best map and recent matches. Click a name on the leaderboard to see their profile.' },
      { type: 'neu', text: 'Ranked mode for players with an account: turn on Ranked in multiplayer. Your Elo rating goes up or down by your placement against everyone in the match. Seasons last 8 weeks, with tiers from Bronze to Master and a ranked leaderboard.' },
    ],
  },
  {
    version: '1.42.0',
    date: '2026-12-19',
    title: 'Armor, healing and supply drops',
    changes: [
      { type: 'neu', text: 'Vests and helmets in three levels. Your vest decides how much shield you can carry: 50, 75 or 100. A new vest from the ground comes with full shield. Better vests are picked up automatically, and a vest of the same level with more shield is swapped. Helmets reduce headshot damage by 20, 30 or 40 %. Both show up next to your name.' },
      { type: 'neu', text: 'Healing items go into your backpack and take a moment to use: Bandage (+20 HP, 2.5 s), Medkit (full HP, 6 s) and Shield Potion (+50 shield, 3.5 s). Press Q to use the best one, or 5, 6 and 7 for a specific item. You can walk while healing. Sprinting, shooting, aiming, reloading or a grenade cancels it, and pressing the key again stops it.' },
      { type: 'neu', text: 'Supply drops: a few times per match a red crate floats down on a parachute into the next zone. Red smoke and a light beam mark the spot, and it shows on the map. Press E to open it: inside are a legendary weapon, sometimes the Phoenix Launcher as well, a level 3 vest and helmet, a medkit and shield potions.' },
      { type: 'neu', text: 'Destructible cover: wooden fences and plank walls on Mountain Valley and Cherry Grove, wooden construction barriers on the streets of Tokyo and fences in the shrine park. Bullets, the blade, grenades, rockets and vehicles break them into flying boards.' },
      { type: 'besser', text: 'Players drop their vest, helmet and healing items when they are eliminated. Bots use all of it: they heal when it is quiet, pick up better gear and race to supply drops.' },
    ],
  },
  {
    version: '1.41.0',
    date: '2026-12-19',
    title: 'Pings, party, friends and chat',
    changes: [
      { type: 'neu', text: 'Pings: press the middle mouse button or Z to mark what you aim at. Enemies, loot, vehicles and places each get their own marker with the distance. In Duo and Squad your team sees your markers on screen, on the minimap and on the big map, and AI teammates run to a marked place.' },
      { type: 'neu', text: 'Chat: press Enter in a match to write to your team (in Solo to everyone). The lobby has its own chat, and a party can chat in the menu.' },
      { type: 'neu', text: 'Friends: signed-in players can add friends by username in the new “Friends” menu, see who is online, in a lobby or in a match, and invite them to a party or a private lobby.' },
      { type: 'neu', text: 'Party: create a party (up to 4 players, guests too) and share its code. When the party leader starts, everyone comes along into the same match, and in Duo and Squad into the same team.' },
      { type: 'neu', text: 'Private lobbies: “+ Private lobby” creates a lobby with its own code. It waits until the host starts it, and the host can still change the map and the mode in the lobby.' },
    ],
  },
  {
    version: '1.40.1',
    date: '2026-12-18',
    title: 'No white border around players',
    changes: [
      { type: 'besser', text: 'Other players no longer have a white border around their outline. Only the thin dark line drawn around them stays.' },
    ],
  },
  {
    version: '1.40.0',
    date: '2026-12-18',
    title: 'Climbing with both hands',
    changes: [
      { type: 'neu', text: 'Climbing now needs the jump key: walk into a wall and hold Space. On the ground you jump up and grab the wall. Let go of Space to drop off the wall. At the top the held key does not make you jump again, press it again to jump.' },
      { type: 'fix', text: 'Climbing now shows up in first person: your weapon goes away and both hands grab the wall in turn and pull you up. While you slide down a wall that is too high, both hands hold on at the top.' },
      { type: 'fix', text: 'No weapon while climbing: you cannot shoot, aim, reload or pull a grenade, and a running reload stops. At the top your hand needs a moment (0.3 s) to get back to the weapon. The crosshair is hidden while you climb.' },
      { type: 'fix', text: 'Other players no longer climb with a floating weapon in their hand, and their climbing arms and legs now move as fast as they actually climb.' },
    ],
  },
  {
    version: '1.39.0',
    date: '2026-12-18',
    title: 'New trees',
    changes: [
      { type: 'neu', text: 'All three maps have new hand-painted trees: pines, leafy trees in green and autumn colours, and pink cherry trees with twisted trunks. Their leaves sway in the wind.' },
      { type: 'besser', text: 'Distant trees use simpler trunks, so the new trees need far fewer draw calls than the old ones and run well on weak graphics chips.' },
    ],
  },
  {
    version: '1.38.4',
    date: '2026-12-18',
    title: 'Hands on the wheel',
    changes: [
      { type: 'fix', text: 'Drivers now hold the handlebar of the motorbike and the steering wheel of the jeep and sports car with both hands. The hands follow when you steer.' },
      { type: 'fix', text: 'In first person you now see your own arms and hands at the wheel. Before, they were squashed into the body by the paper look and stayed out of view.' },
      { type: 'besser', text: 'The steering wheel turns with the steering and has spokes, so you can see it turn.' },
    ],
  },
  {
    version: '1.38.3',
    date: '2026-12-18',
    title: 'Spectating in first person',
    changes: [
      { type: 'fix', text: 'When you spectate a player on foot, you now see exactly what they see: their weapon and hands in first person, like when you play yourself, including recoil, muzzle flash and reload animations.' },
      { type: 'fix', text: 'Spectating no longer looks doubled or blurry. The camera used to sit in the animated head of the figure, which bobs with every step and shot. It now sits at eye level like your own camera.' },
      { type: 'fix', text: 'No more see-through arms or a missing weapon while spectating: the watched figure is hidden, its weapon is shown in front of the camera instead.' },
    ],
  },
  {
    version: '1.38.2',
    date: '2026-12-18',
    title: 'Smooth jump from the dragon',
    changes: [
      { type: 'fix', text: 'In free fall and under the parachute the camera no longer shakes back and forth every frame. The paper look squashed your own figure toward the camera, which moved the head, which moved the camera again. This made the whole picture look blurry and jittery.' },
      { type: 'fix', text: 'Bailing out of the dragon no longer jerks the picture several metres in one frame: your figure now glides from the saddle to its jump spot.' },
    ],
  },
  {
    version: '1.38.1',
    date: '2026-12-18',
    title: 'Which graphics card is the game using?',
    changes: [
      { type: 'neu', text: 'Settings → Graphics now shows which graphics chip your browser gives the game. On laptops with two GPUs this tells you at a glance whether the fast one is in use.' },
      { type: 'neu', text: 'If the browser renders without any graphics card (software rendering, e.g. "llvmpipe" or "SwiftShader"), the main menu shows a warning with steps for Firefox and Chrome, because no graphics setting can make the game fast in that case.' },
    ],
  },
  {
    version: '1.38.0',
    date: '2026-12-18',
    title: 'Pull the pin, wind up, throw',
    changes: [
      { type: 'neu', text: 'Grenades now have a throw animation: your weapon drops, your right hand brings up the grenade, your left hand pulls the pin (with a click), then you wind up over your shoulder and hold the grenade cocked while the key is held.' },
      { type: 'neu', text: 'Releasing the key swings your arm forward and the grenade leaves your hand; on frag grenades the spoon flies off. Then your weapon comes back up.' },
      { type: 'besser', text: 'If you only tap the grenade key, the throw happens right after the wind-up (about 0.6 s) instead of instantly. You cannot aim down sights while holding a grenade.' },
    ],
  },
  {
    version: '1.37.0',
    date: '2026-12-18',
    title: 'Kumo Royale is now in English',
    changes: [
      { type: 'besser', text: 'All texts in the game are now in English: start screen, menu, settings, lobby, HUD, hints, kill feed, results, leaderboard, server messages and these release notes.' },
      { type: 'besser', text: 'Maps, weapons and character titles have English names: Mountain Valley, Cherry Grove and Tokyo; Cherry Pistol, Moonlight Sniper Rifle, Phoenix Launcher and more.' },
      { type: 'besser', text: 'Guests now get names like “Player4821”. Like the old “Spieler” names, they are reserved and are removed from the leaderboard.' },
      { type: 'besser', text: 'The legal notice and privacy policy stay in German, the links are now called “Legal notice” and “Privacy”.' },
    ],
  },
  {
    version: '1.36.0',
    date: '2026-12-18',
    title: 'New HUD layout',
    changes: [
      { type: 'besser', text: 'The minimap is now at the top left, with the zone and the way to the zone below it. At the top right, small boxes count players alive, teams and kills, with the kill feed below.' },
      { type: 'besser', text: 'At the bottom left you see your team and below it your own card with name, shield (four plates of 25 each) and health.' },
      { type: 'neu', text: 'At the bottom right all weapons are listed one below the other, each with picture, name, rarity and ammo. The blade sits slim on top. The weapon in your hand is larger, underlined in yellow and sticks out to the left; when switching, the highlight slides to the new weapon. Magazine large, reserve small, red when the magazine is almost empty. The grenades are below.' },
      { type: 'besser', text: 'The altimeter during the jump is smaller and now sits on the right.' },
    ],
  },
  {
    version: '1.35.0',
    date: '2026-12-18',
    title: 'First person only',
    changes: [
      { type: 'besser', text: 'Kumo Royale is now always played in first person. The “View” option in the menu is gone, all matches (single and multiplayer, Solo, Duo and Squad) run in first person, and all players end up in the same lobbies again.' },
      { type: 'neu', text: 'On the dragon you still see your character from behind and have the whole map in view. As soon as you jump, the camera moves into your character’s eyes in just over a second: in free fall and under the parachute you are in first person, and looking up shows the open canopy.' },
      { type: 'neu', text: 'Altimeter while jumping: a note shows your height above the ground, a scale up to flight altitude with a red mark at 20 m (where the parachute opens automatically) and your falling speed in km/h. It only appears after jumping off the dragon and disappears on landing.' },
      { type: 'besser', text: 'The dragon flies higher (160 instead of 92 m). Free fall now lasts about twice as long.' },
      { type: 'neu', text: 'When driving you sit inside the vehicle: in the Jeep with steering wheel, hood and windshield frame in front of you, on the motorbike with the handlebars in view.' },
      { type: 'neu', text: 'After being eliminated you watch other players directly through their eyes and see where they are looking.' },
      { type: 'fix', text: 'The camera image was one frame late (noticeable as a slight drag on fast turns). Your own vehicle sometimes stayed invisible after long jumps.' },
    ],
  },
  {
    version: '1.34.0',
    date: '2026-12-18',
    title: 'More frames per second',
    changes: [
      { type: 'besser', text: 'The game does much less work per frame: positions are only calculated for visible things, not for all of the up to 25,000 parts of the map (distant loot, vehicles out of sight). In Tokyo this cuts the drawing time to about a third.' },
      { type: 'besser', text: 'Jeep, sports car, motorbike and loot are made of far fewer parts (three vehicles: 87 instead of 484 draw calls). They look exactly the same.' },
      { type: 'neu', text: 'Dynamic resolution (Settings > Graphics, on by default): if the frame rate drops below 60, the 3D image is rendered softer in steps down to 70 % and sharpened again as soon as the device has room. Menus and HUD always stay sharp. With “Show FPS” you see the current resolution.' },
      { type: 'neu', text: 'New option Pixel density for high-resolution screens (Windows scaling above 100 %): Low 1×, Medium 1.25×, High 1.5×, Ultra 2× (full sharpness). Before, every level rendered up to 2×, which is up to four times as many pixels.' },
      { type: 'neu', text: 'On the very first start the game picks the preset to match your graphics card: integrated graphics (e.g. Intel) start on Medium, software rendering on Low, everything else on High. If you already saved settings, you keep them.' },
      { type: 'besser', text: 'Characters behind you or outside the picture are no longer drawn and are only animated every 0.1 s. As soon as they come into view, they are back in the right pose immediately.' },
    ],
  },
  {
    version: '1.33.0',
    date: '2026-12-18',
    title: 'Magazines and reloading',
    changes: [
      { type: 'neu', text: 'Every weapon has a magazine: pistol 12, revolver 6, SMG 30, shotgun 6, auto shotgun 8, rifle 30, LMG 45, Falcon Eye 10, sniper rifle 5, launcher 1 rocket. The HUD at the bottom shows rounds in the magazine / reserve.' },
      { type: 'neu', text: 'Reload with R (changeable in the key bindings) or automatically when the magazine is empty. An empty magazine takes longer because the weapon also has to be charged. Higher rarity reloads faster (up to −15 %). A bar above the center shows the progress.' },
      { type: 'neu', text: 'Reload animations in first person and shoulder view: magazine out, new one in, pull the charging handle; for the revolver, swing out the cylinder and use a speed loader; for the shotgun, shell by shell, shooting in between cancels; for the launcher, a new warhead. Other players see and hear you reload.' },
      { type: 'besser', text: 'Switching weapons, getting in as a driver or being knocked down cancels reloading. The AI reloads in quiet moments.' },
    ],
  },
  {
    version: '1.32.0',
    date: '2026-12-17',
    title: 'First person reworked, real zoom and bolt action',
    changes: [
      { type: 'fix', text: 'Weapons in first person are always easy to see: sniper rifle, Falcon Eye, LMG, SMG and auto shotgun sat up to 65 cm in front of the eye and looked tiny, and the revolver almost vanished below the screen edge when hip firing. Now every weapon is held by its grip, the same distance in front of the eye.' },
      { type: 'fix', text: 'The weapon in first person now has its own fixed field of view: it looks the same at every field of view setting (60–100°) and every zoom, and is no longer cut off at the screen edge or right in front of the camera.' },
      { type: 'besser', text: 'Real zoom when aiming: the magnification is now calculated correctly (before, the game only divided the field of view, so at 100° hardly any zoom was left) and is more noticeable: pistol 1.35×, revolver 1.5×, SMG 1.5×, shotgun 1.3×, auto shotgun 1.4×, rifle 1.8×, LMG 1.7×, launcher 1.6×, Falcon Eye 3.5×, sniper rifle 6×.' },
      { type: 'neu', text: 'The sniper rifle is a bolt action: after every shot the right hand pulls the bolt up, back and forward again, the empty case flies out, with the click of the bolt. In the scope you briefly take your eye off the eyepiece. Other players see your character work the bolt.' },
    ],
  },
  {
    version: '1.31.0',
    date: '2026-12-17',
    title: 'Big map in your hands (M)',
    changes: [
      { type: 'neu', text: 'Press M to unfold a big paper map that your character holds in both hands, in first person and shoulder view. Press M again, click or aim to fold it away. You can keep walking, but not shoot.' },
      { type: 'neu', text: 'On the map: terrain and places with grid squares A–H and 1–8, current and next zone with time left, a dashed path into the next zone, your arrow with view direction, your team with names and status, spotted vehicles, dragon route, scale, compass and legend.' },
      { type: 'besser', text: 'The mute key is gone (M now belongs to the map). Set the volume in the settings as before. If you had muted the sound with M, you hear it again.' },
    ],
  },
  {
    version: '1.30.0',
    date: '2026-12-17',
    title: 'Frag grenades and smoke grenades',
    changes: [
      { type: 'neu', text: 'Frag grenades and smoke grenades lie around as loot and are picked up as you walk past (2 per find). They have their own slots next to the weapons: at most 4 frag and 3 smoke grenades.' },
      { type: 'neu', text: 'Throwing: hold G (frag grenade) or H (smoke grenade) to see the arc with landing point and blast radius, release to throw. Grenades fly a good 30 m in an arc, bounce off walls and the ground and roll to a stop. Both keys can be changed in the key bindings.' },
      { type: 'neu', text: 'Frag grenade: goes off 3 seconds after the throw and blinks faster and faster. Radius 7 m, 90 damage in the core, 20 % at the edge. Walls protect, your own team stays unharmed, you yourself take half damage. A red arrow warns you when a grenade lies next to you.' },
      { type: 'neu', text: 'Smoke grenade: a thick cloud (6 m radius) for 15 seconds. AI opponents do not see or shoot anyone through the smoke, name tags disappear in it. Bullets still pass through.' },
      { type: 'neu', text: 'The AI throws frag grenades at opponents and where someone just disappeared behind cover, smokes itself in when low on health and runs away from grenades on the ground.' },
      { type: 'besser', text: 'Performance: all smoke clouds together are a single draw call, and so is the arc preview.' },
    ],
  },
  {
    version: '1.29.0',
    date: '2026-12-17',
    title: 'Shinkansen over Tokyo',
    changes: [
      { type: 'neu', text: 'In Tokyo a Shinkansen races over the eastern track of the elevated railway at 270 km/h 4 to 5 times per round, alternating from the north and the south. Anyone standing on this track when the train comes is eliminated at once (in Duo and Squad too, without being knocked down).' },
      { type: 'neu', text: 'Warning 8 seconds ahead: the signals on the masts of the elevated railway flash red, a bell rings at the track, and everyone nearby gets a hint. If your character is on the track, “Shinkansen incoming!” appears. The train honks as it comes in and just before it reaches you.' },
      { type: 'neu', text: 'You are safe on the western track next to the parked trains, on their roof or down on the street.' },
      { type: 'besser', text: 'AI opponents clear the track at the warning and do not walk onto it while the train is on its way.' },
    ],
  },
  {
    version: '1.28.0',
    date: '2026-12-17',
    title: 'Parachute in the match, climbing limit and sturdier vehicles',
    changes: [
      { type: 'neu', text: 'Parachute during the match too: if you jump off something high, the jump key opens the parachute after the double jump when you are at least 3.6 m above the ground (twice the character’s height). A hint shows when this is possible. The landing never causes fall damage. Unlike after jumping off the dragon, you can be hit under the parachute and cannot shoot.' },
      { type: 'besser', text: 'Climbing goes up to 9 m at most (about three floors). If the wall is higher, you slowly slide back down without damage. Houses in Mountain Valley and Cherry Grove, the tower, small shops and the elevated railway in Tokyo can still be climbed, skyscrapers, tall ruins and the TV tower no longer.' },
      { type: 'fix', text: 'Bots no longer die from fall damage: they no longer climb skyscrapers and catch deep falls with double jump and parachute (before, almost one in five bot deaths in Tokyo).' },
      { type: 'fix', text: 'Vehicles no longer take damage when they hop over curbs, crests, crater rims or rubble. Before, the speed up the slope counted as an impact, and even a small hop cost up to 128 health. Landings only cause damage from a drop of 8 m.' },
      { type: 'besser', text: 'Low obstacles up to 2 m (rubble, crates, car wrecks, walls, fences) now only slow vehicles down, without damage. A high-speed crash into houses, ruins, buses or other vehicles still causes damage.' },
    ],
  },
  {
    version: '1.26.0',
    date: '2026-12-17',
    title: 'Legal notice and privacy policy',
    changes: [
      { type: 'neu', text: 'Legal notice (Impressum) and privacy policy: linked at the bottom right of the start screen and in the main menu (they open in a new tab), and also reachable directly at /impressum and /datenschutz.' },
      { type: 'neu', text: 'The privacy policy explains briefly and completely what the game stores: account, leaderboard, sign-in cookie and settings in the browser. No tracking, no ads, no third-party content.' },
    ],
  },
  {
    version: '1.25.0',
    date: '2026-12-17',
    title: 'Jeep, sports car, passengers, shooting from vehicles and jumps',
    changes: [
      { type: 'neu', text: 'The car is now a Jeep: a boxy off-roader with big knobby tires, hardtop, slotted grille, round headlights and a spare wheel.' },
      { type: 'neu', text: 'New sports car for 2 people (Tokyo): a low two-seater with wedge nose, fastback, diffuser, big rear wing, racing stripes and red brake calipers, the fastest vehicle in the game. At top speed flames shoot out of the exhaust. The passenger can shoot out of the window.' },
      { type: 'besser', text: 'Vehicle stats retuned. Speed: motorbike 86 km/h, Jeep 101 km/h, sports car 137 km/h. Durability: Jeep 520, sports car 380, motorbike 200 health.' },
      { type: 'besser', text: 'Occupants take less damage the sturdier the vehicle is: 100 % on the motorbike, 75 % in the sports car, 50 % in the Jeep (hits while leaning out, accidents, explosions).' },
      { type: 'neu', text: 'Passengers: the motorbike and sports car seat 2 people, the Jeep 4. Press F to get in (behind the wheel if it is free, otherwise into the next free seat). Only your own team can get in.' },
      { type: 'neu', text: 'Passengers can aim and shoot with all firearms, including the launcher. In the Jeep you lean out of the window to do so and can then be hit in the upper body, otherwise the body of the car protects you. On the motorbike both riders can be hit.' },
      { type: 'neu', text: 'New key “Switch seat” (default X, changeable in the key bindings): moves to the next free seat, including the driver’s seat.' },
      { type: 'neu', text: 'In Duo and Squad, AI teammates get in with you when you stop nearby, shoot from the vehicle and get out with you.' },
      { type: 'besser', text: 'Driving physics: vehicles no longer stick to the ground. Over crests and edges they take off with momentum, nothing steers in the air, hard landings cause damage.' },
      { type: 'besser', text: 'Vehicles tilt forward, backward and sideways with the terrain, in the air the nose follows the flight path, and they bounce on landing.' },
      { type: 'besser', text: 'The Jeep’s windows are tinted and see-through: you can see the driver and passengers inside.' },
      { type: 'besser', text: 'Drivable vehicles are intact in devastated Tokyo too: no soot, no dents, no more smoke (smoke only with real damage).' },
    ],
  },
  {
    version: '1.24.1',
    date: '2026-12-17',
    title: 'Weapon textures fixed',
    changes: [
      { type: 'fix', text: 'The new weapon models appeared without textures on the server because the page’s security rules blocked loading them. Metal, wood and plastic are visible again.' },
    ],
  },
  {
    version: '1.24.0',
    date: '2026-12-17',
    title: 'Real weapon models',
    changes: [
      { type: 'neu', text: 'All ten weapons are now detailed 3D models of real counterparts (pistol, revolver, Uzi, pump shotgun, Saiga, AR rifle, RPK, Dragunov, bolt-action rifle, RPG) with metal, wood and plastic surfaces.' },
      { type: 'besser', text: 'Hands sit on the real grip: support hand on the pump, handguard or foregrip, both hands on pistol and revolver.' },
      { type: 'besser', text: 'When aiming, iron sights, red dot and scope line up exactly with the line of fire of the new models.' },
      { type: 'besser', text: 'Rarity stays visible: emblem, glowing rings on the barrel and a crystal on legendary weapons.' },
      { type: 'besser', text: 'Small downloads: all weapons together about 3.5 MB (compressed textures and geometry). Sources and licenses in models/weapons/LIZENZ.txt.' },
    ],
  },
  {
    version: '1.23.0',
    date: '2026-12-16',
    title: 'Accounts and guest access',
    changes: [
      { type: 'neu', text: 'There is now a start screen before the main menu: sign in, create an account (just username and password) or play as a guest.' },
      { type: 'neu', text: 'With “Stay signed in” you go straight to the main menu for 30 days. The menu shows who you are playing as, and you can sign out there too.' },
      { type: 'besser', text: 'The leaderboard only counts signed-in players. Every name belongs to exactly one account, nobody can play under your name.' },
      { type: 'besser', text: 'Guests automatically get a name like “Spieler4821” and are not ranked.' },
      { type: 'besser', text: 'Passwords are only stored hashed (scrypt). After too many wrong attempts, sign-in is locked for a short time.' },
    ],
  },
  {
    version: '1.22.0',
    date: '2026-12-16',
    title: 'Smoother play when things get busy',
    changes: [
      { type: 'fix', text: 'Below 30 FPS or on short hitches, movements got lost and the character was pulled back. Inputs are now sent collected per frame and repeated to be safe.' },
      { type: 'besser', text: 'Opponents move more evenly: the buffer adapts to the network (shorter on a good connection, longer with jitter), and if a packet arrives late, movements are briefly extrapolated instead of stopping.' },
      { type: 'neu', text: 'New option “Show ping” (Graphics › Display): ping, packet jitter and current buffer.' },
      { type: 'besser', text: 'Smaller data packets: eliminated players are no longer sent after a short time (about half the data in full Tokyo rounds).' },
    ],
  },
  {
    version: '1.21.0',
    date: '2026-12-16',
    title: 'Realistic 4K textures',
    changes: [
      { type: 'neu', text: 'New graphics setting “Textures” (Graphics › World): Painted or Realistic in 1K, 2K or 4K.' },
      { type: 'neu', text: 'Realistic shows grass, dirt paths, cobblestones, sand, rock, stone walls, house walls, roofs, wood, tree bark and, in Tokyo, asphalt, sidewalks and concrete as real photos with surface depth (normal maps). Characters, leaves and sky stay in anime style.' },
      { type: 'besser', text: 'The Ultra preset now uses realistic 4K textures. Low, Medium and High keep the painted look.' },
      { type: 'besser', text: 'The textures are heavily compressed (KTX2) and load in the background, the game starts without waiting.' },
    ],
  },
  {
    version: '1.20.0',
    date: '2026-12-16',
    title: 'New graphics menu',
    changes: [
      { type: 'neu', text: 'The settings now have tabs: General, Graphics, Sound and Keys.' },
      { type: 'neu', text: 'Graphics can be set one by one: resolution scale, anti-aliasing, field of view, FPS limit, FPS display, shadows, contact shadows, water reflections, glow, view distance, grass & plants, terrain and character detail, particles & smoke, living map, screen shake and speed lines.' },
      { type: 'neu', text: 'Presets Low, Medium, High and the new Ultra (sharper shadows). If you change single values, you see “Custom”. Your previous graphics level is kept.' },
    ],
  },
  {
    version: '1.19.0',
    date: '2026-12-16',
    title: 'PC only',
    changes: [
      { type: 'besser', text: 'Kumo Royale is now fully designed for PC with mouse and keyboard. The touch controls for phone and tablet are removed: no joystick, no on-screen buttons, no phone HUD and no hint to rotate to landscape anymore.' },
      { type: 'besser', text: 'The “Controls” setting (Automatic, Touch, Mouse & keyboard) no longer exists. All hints in the game always show the keys from your key bindings.' },
      { type: 'besser', text: 'Without saved settings, graphics always start on “High”.' },
    ],
  },
  {
    version: '1.18.1',
    date: '2026-12-16',
    title: 'Cleaner installation',
    changes: [
      { type: 'besser', text: 'The leaderboard database uses a newer version. Installing on the server no longer shows a warning about an outdated helper package, and fewer packages are installed.' },
    ],
  },
  {
    version: '1.18.0',
    date: '2026-12-16',
    title: 'First person as its own mode',
    changes: [
      { type: 'neu', text: 'New mode “First person”: under “View” in the menu you choose between shoulder camera and first person. In a first-person match, the first-person view stays fixed the whole time.' },
      { type: 'neu', text: 'In first person you see your hands and arms in your character’s colors. The weapon bobs while walking, lags slightly when looking around and lowers while sprinting, the blade swings across the screen when striking.' },
      { type: 'neu', text: 'In multiplayer, first-person players only join rooms with other first-person players. In private rooms, the person who creates the room decides the view.' },
      { type: 'besser', text: 'The start menu shows map, mode and view as small photos. The selected photo is taped in and in color.' },
      { type: 'besser', text: 'On the dragon, in free fall, under the parachute and in vehicles the camera shows you from behind; after landing and getting out it goes back to first person.' },
      { type: 'fix', text: 'When aiming, the weapon no longer pokes into walls or opponents, and the camera no longer looks through walls.' },
    ],
  },
  {
    version: '1.17.0',
    date: '2026-12-16',
    title: 'Tokyo in ruins',
    changes: [
      { type: 'neu', text: 'Tokyo is devastated: many skyscrapers have collapsed and lie as piles of rubble in the street, others lean crookedly against their neighbors. Many towers are missing their upper floors, broken-off tower pieces lie across the streets.' },
      { type: 'neu', text: 'The ground is torn open in many places: long cracks and craters in the asphalt. You can walk into them and get out again.' },
      { type: 'neu', text: 'Fires burn all over the city, but not everywhere: in rubble piles, car wrecks, buses, crashed helicopters, on roofs and out of windows. Standing in fire costs 12 health per second, the shield only blocks half of it.' },
      { type: 'neu', text: 'All cars at the roadside are burnt-out wrecks, some lie on their roof. The drivable cars and motorbikes are dented, some are smoking.' },
      { type: 'besser', text: 'Plumes of smoke and a smoky sky hang over the city, the TV tower is bent. Close to the fire you hear it roar and crackle.' },
      { type: 'besser', text: 'The minimap shows rubble, cracks in the ground and fires. The AI walks around fire and gets out of it immediately.' },
    ],
  },
  {
    version: '1.16.0',
    date: '2026-12-16',
    title: 'Free fall and parachute',
    changes: [
      { type: 'neu', text: 'After jumping off the dragon you first fall freely: fast and downwards, steerable with WASD, even faster in a dive with Shift. That way you land early but do not get far.' },
      { type: 'neu', text: 'Press Space (on phones the “Chute” button) to open the parachute. It opens by itself 20 m above the ground or a roof at the latest. The height is shown at the bottom of the screen.' },
      { type: 'besser', text: 'The parachute opens with a jolt and a sound and brakes softly. Open, you glide farther than before but sink more slowly. Landing never causes fall damage.' },
      { type: 'besser', text: 'The AI opens its parachute early when its landing spot is far away, and otherwise falls until just above the ground.' },
    ],
  },
  {
    version: '1.15.0',
    date: '2026-12-16',
    title: 'Weapon firmly in hand',
    changes: [
      { type: 'fix', text: 'The weapon no longer sticks through the hand: the shooting hand now wraps around the grip, with the thumb around the back.' },
      { type: 'besser', text: 'The second hand holds the weapon too: both hands on pistol and revolver, on the handguard for long guns, on the pump for the pump shotgun and on the front grip for the launcher. The left arm no longer goes through the weapon.' },
      { type: 'besser', text: 'Long guns are held closer to the body, with the upper body slightly turned. The barrel still points at the target.' },
    ],
  },
  {
    version: '1.14.0',
    date: '2026-12-16',
    title: 'Real weapon shapes',
    changes: [
      { type: 'besser', text: 'All firearms have new models instead of blocks: round barrels with muzzle brakes, angled grips, curved magazines, trigger guards, cut-out stocks, real scopes. Plus details like a revolver cylinder, pump grip, drum magazine, bipod and ammo box.' },
      { type: 'besser', text: 'Colors, rarity color, star motif and glowing rings stay. The legendary crystal now sits on the star motif on the side.' },
      { type: 'fix', text: 'The muzzle flash now comes exactly out of the barrel, in first person as for other characters.' },
    ],
  },
  {
    version: '1.13.0',
    date: '2026-12-15',
    title: 'Legendary launcher',
    changes: [
      { type: 'neu', text: 'New weapon, legendary only: the Phoenix Launcher. It fires rockets that fly visibly, drop slightly and explode on impact. The explosion hits everyone within 5 m (120 damage in the center, less at the edge), walls protect.' },
      { type: 'neu', text: 'Very rare: at most 2 (Cherry Grove), 3 (Mountain Valley) or 6 (Tokyo) launchers per match, most likely in centers and towers. 3 rockets when found, at most 6, ammo boxes do not refill rockets.' },
      { type: 'neu', text: 'Works against vehicles too: a direct hit destroys a motorbike, a car needs two. Anyone in a car is protected by its body until it explodes.' },
      { type: 'neu', text: 'Own model with warhead, flip-up sight with marks for 50 and 100 m when aiming, firing and explosion sounds (spatial like all sounds), smoke trail.' },
      { type: 'neu', text: 'No friendly fire in the team. But if you stand too close to your own explosion, you take half the damage yourself.' },
      { type: 'besser', text: 'The AI picks up the launcher and uses it at medium range (aims at the feet, leads moving targets), and switches weapons up close.' },
      { type: 'fix', text: 'If you are eliminated by an explosion or an accident without an opponent, you now see the right reason instead of “You left the match”.' },
    ],
  },
  {
    version: '1.12.0',
    date: '2026-12-15',
    title: 'More lively maps',
    changes: [
      { type: 'neu', text: 'Flocks of birds circle overhead: swallows and herons in the valley, crows, pigeons and gulls high above the roofs in Tokyo.' },
      { type: 'neu', text: 'Blossoms fall under the cherry trees and drift in the wind, now and then a leaf falls from the other trees. Butterflies flutter above the wildflowers and in the shrine park.' },
      { type: 'neu', text: 'Smoke rises from the roofs of some farmhouses, in Tokyo steam rises from manholes in the street.' },
      { type: 'neu', text: 'Duck families swim on ponds and the river, water lilies float on the ponds.' },
      { type: 'neu', text: 'Tokyo: neon signs and vending machines pulse (some flicker), video walls change their ads, lantern strings sway over the side streets, red warning lights blink on skyscrapers and the TV tower.' },
      { type: 'neu', text: 'Ambient sounds: gusts of wind, birdsong and splashing water in the valley; in Tokyo city noise, crows, distant trains and the “piyo piyo” of the pedestrian light at the big crossing. High in the air it gets windier and quieter. Controlled by the “Effects” slider.' },
      { type: 'besser', text: 'All of this is visual only: no effect on cover, hits or loot. On “Low” (phone) there are fewer particles.' },
    ],
  },
  {
    version: '1.11.0',
    date: '2026-12-15',
    title: 'New sounds and menu music',
    changes: [
      { type: 'neu', text: 'Menu music “Wolkenweg” (Cloud Path): an original, calm melody with electric piano, bass and a lo-fi beat. It only plays in the main menu, starts after the first click or tap (browsers only allow sound after that) and fades out gently when the match starts.' },
      { type: 'neu', text: 'Volume sliders in the settings: master, effects and menu music separately, saved in the browser.' },
      { type: 'besser', text: 'All sounds reworked: shots made of crack, body, pressure and reverb, with a sound of their own for each weapon (cycling the Falcon Eye, pumping the shotgun), plus hits, explosions, dragon, landing and more. Every sound is a little different every time.' },
      { type: 'besser', text: 'Spatial sound: shots, footsteps, engines and explosions come from the left or right and get quieter, duller and more echoing with distance.' },
      { type: 'neu', text: 'Footsteps: you hear your own and those of nearby characters (much quieter when crouching, a splash in water).' },
      { type: 'besser', text: 'Volumes balanced against each other, engines quieter, a limiter prevents clipping when many shots fire at once.' },
    ],
  },
  {
    version: '1.10.0',
    date: '2026-12-15',
    title: 'Duo and Squad',
    changes: [
      { type: 'neu', text: 'New mode in the start menu: Solo, Duo (teams of 2) or Squad (teams of 4), on all three maps, alone against AI or online. AI takes free team slots, humans are grouped in the order they join (so with a room code, with friends).' },
      { type: 'neu', text: 'No friendly fire: bullets pass through your own team, and explosions and running them over do not hurt them either.' },
      { type: 'neu', text: 'Knock down and revive: if you lose all your health in a team, you go down and crawl as long as someone from your team is still standing. Pressing E next to you (phone: “Help”) and staying still for 5 seconds revives you with 30 HP. Without help you bleed out after a good 30 seconds.' },
      { type: 'neu', text: 'The last team wins, and all members get the victory and the victory screen, even those eliminated earlier.' },
      { type: 'neu', text: 'Team overview with health at the top left, colored markers above your team (also through walls), team dots on the minimap, team numbers in the overview and results.' },
      { type: 'neu', text: 'Sounds: knocked down, the hit that knocks someone down, a warning when a teammate is down, a pulse while reviving and a chord when it worked.' },
      { type: 'besser', text: 'AI teammates jump with you, stay near you and revive you.' },
    ],
  },
  {
    version: '1.9.1',
    date: '2026-12-15',
    title: 'Aiming in first person',
    changes: [
      { type: 'besser', text: 'When aiming, the view switches to first person: you raise the weapon to your eye and look over the iron sights, through the red dot or the holographic ring.' },
      { type: 'besser', text: 'The weapon keeps its size on screen when zooming and recoils when shooting, shots come out of its muzzle.' },
    ],
  },
  {
    version: '1.9.0',
    date: '2026-12-15',
    title: 'Aiming with all weapons',
    changes: [
      { type: 'neu', text: 'All firearms can aim (PC: hold right click, phone: “Aim” button). When aiming, shots spread much less.' },
      { type: 'neu', text: 'Every weapon has its own sight: iron sights on pistol, revolver and shotgun, red dot on SMG and auto shotgun, holographic ring on rifle and LMG, a scope on the Falcon Eye (2.5×).' },
      { type: 'besser', text: 'The sniper rifle is inaccurate from the hip, but exact through the scope.' },
      { type: 'besser', text: 'AI opponents aim at range too.' },
    ],
  },
  {
    version: '1.8.0',
    date: '2026-12-15',
    title: 'Cars and motorbikes',
    changes: [
      { type: 'neu', text: 'Vehicles: in Tokyo cars and motorbikes stand on the streets, in Mountain Valley motorbikes near villages and shrines. Cherry Grove has no vehicles.' },
      { type: 'neu', text: 'Press F to get in and out (changeable in the settings). W throttle, S brake and reverse, A/D steer, Space handbrake. On phones an “Enter” button appears next to a vehicle, and the joystick steers.' },
      { type: 'neu', text: 'Vehicles take damage from shots and hard collisions, smoke and finally explode. Anyone run over on foot loses health. In a car the body protects you, on a motorbike you can still be hit. No shooting while driving.' },
      { type: 'neu', text: 'Sounds: engine with gear changes, door and starter when getting in, getting out, tire squeal, impact and explosion.' },
      { type: 'besser', text: 'Free vehicles nearby appear as blue dots on the minimap.' },
    ],
  },
  {
    version: '1.7.2',
    date: '2026-12-15',
    title: 'Tidier leaderboard',
    changes: [
      { type: 'besser', text: 'Every server start clears the leaderboard of automatically assigned names like “Spieler1234”. If you want to be ranked, give yourself your own name.' },
    ],
  },
  {
    version: '1.7.1',
    date: '2026-12-15',
    title: 'Always full matches',
    changes: [
      { type: 'fix', text: 'Online matches are always filled with AI opponents up to the map’s player count (Mountain Valley 50, Cherry Grove 32, Tokyo 100). An old server setting could limit this to 24 or 40 before.' },
      { type: 'besser', text: 'The lobby shows how many humans and how many AI opponents are playing.' },
    ],
  },
  {
    version: '1.7.0',
    date: '2026-12-15',
    title: 'More players per map',
    changes: [
      { type: 'neu', text: 'Mountain Valley now has 50 players, Cherry Grove 32 and Tokyo 100. Free slots are filled with AI opponents in single and multiplayer.' },
      { type: 'besser', text: 'The player list (Tab) shows big rounds in up to four columns, the lobby groups the AI slots into one tile.' },
    ],
  },
  {
    version: '1.6.0',
    date: '2026-12-15',
    title: 'Double jump and fall damage',
    changes: [
      { type: 'neu', text: 'Double jump: press jump again in the air (phone: tap the jump button again). You can also change direction while doing so.' },
      { type: 'neu', text: 'Fall damage: falling far costs health, a fall from a great height is deadly. The shield does not protect.' },
      { type: 'besser', text: 'Gliding always lands safely, climbing and jumping off a wall reset the fall. Aiko catches herself a little higher thanks to her better jump.' },
      { type: 'besser', text: 'AI opponents use the double jump to dodge and get over obstacles.' },
    ],
  },
  {
    version: '1.5.0',
    date: '2026-12-15',
    title: 'Full lobbies in multiplayer',
    changes: [
      { type: 'besser', text: 'Online matches are now filled with AI opponents up to the map limit: 40 players on Mountain Valley and Tokyo (24 before), 16 on Cherry Grove.' },
    ],
  },
  {
    version: '1.4.0',
    date: '2026-12-15',
    title: 'Victory screen and slow motion',
    changes: [
      { type: 'neu', text: 'After the last elimination, the match continues in slow motion for a few seconds. The winner can keep moving during it.' },
      { type: 'neu', text: 'Full-screen victory screen: a photo of the last moment, a “Victory!” stamp and your stats from the match; from there you go to the results or straight into the next round.' },
    ],
  },
  {
    version: '1.3.0',
    date: '2026-12-15',
    title: 'Scope for the sniper rifle',
    changes: [
      { type: 'neu', text: 'The Moonlight Sniper Rifle has a scope with fourfold magnification: on PC hold right click (changeable in the key bindings).' },
      { type: 'neu', text: 'Phone: with the sniper in hand an “Aim” button appears, tapping it turns the scope on and off.' },
    ],
  },
  {
    version: '1.2.0',
    date: '2026-12-15',
    title: 'Every character plays differently',
    changes: [
      { type: 'neu', text: 'Characters have their own strengths and weaknesses, shown in the character selection.' },
      { type: 'neu', text: 'Kaito runs faster, Takeshi takes more hits, Aiko climbs, jumps and glides better.' },
      { type: 'neu', text: 'Ren hits hard with the blade, Hikari shoots more precisely, Yuna carries a third weapon (key 4).' },
      { type: 'besser', text: 'The AI opponents play with their character’s stats too.' },
    ],
  },
  {
    version: '1.1.0',
    date: '2026-12-15',
    title: 'Two new maps, custom key bindings and more accurate hits',
    changes: [
      { type: 'neu', text: 'New map Cherry Grove: a small map for quick rounds with 16 players, everyone starts with a pistol.' },
      { type: 'neu', text: 'New map Tokyo: a big city with skyscrapers, a crossing, TV tower, river and elevated railway.' },
      { type: 'neu', text: 'Choose the map in the start menu. Online matchmaking is separated by map.' },
      { type: 'neu', text: 'PC: key bindings can be freely changed in the settings, mouse buttons too.' },
      { type: 'neu', text: 'What’s new in the menu shows what changed in the latest version.' },
      { type: 'besser', text: 'The paper look is now the default design, the old anime style is gone.' },
      { type: 'besser', text: 'Phone: HUD and weapon slots rearranged so nothing is covered anymore.' },
      { type: 'besser', text: 'Smoother running animation without stumbling.' },
      { type: 'fix', text: 'Hits are detected more accurately, short clicks are no longer lost.' },
    ],
  },
  {
    version: '1.0.0',
    date: '2026-12-15',
    title: 'Bigger map, touch controls and weapon rarities',
    changes: [
      { type: 'neu', text: 'Weapons with rarity, climbing, hotspots and faster zones.' },
      { type: 'neu', text: 'First draft of the paper look for world and characters.' },
      { type: 'neu', text: 'Touch controls for phone and tablet, landscape hint and installation as a web app.' },
      { type: 'neu', text: 'Crouching, sliding and a dragon flight at the start of the match.' },
      { type: 'besser', text: 'Bigger map (900 m) with new landmarks and 24 to 32 players.' },
    ],
  },
];

export const LATEST_VERSION = CHANGELOG[0].version;

const LABELS = { neu: 'New', besser: 'Improved', fix: 'Fixed' };
const SEEN_KEY = 'kumo.changelogSeen';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDate(iso) {
  const [y, m, d] = iso.split('-');
  return `${MONTHS[Number(m) - 1]} ${Number(d)}, ${y}`;
}

function renderEntry(entry) {
  const section = document.createElement('section');
  section.className = 'cl-entry';
  const head = document.createElement('h3');
  head.innerHTML = '<span class="cl-version"></span> <time></time>';
  head.querySelector('.cl-version').textContent = `Version ${entry.version}`;
  head.querySelector('time').textContent = formatDate(entry.date);
  head.querySelector('time').dateTime = entry.date;
  const title = document.createElement('p');
  title.className = 'cl-title';
  title.textContent = entry.title;
  const list = document.createElement('ul');
  for (const change of entry.changes) {
    const li = document.createElement('li');
    const tag = document.createElement('b');
    tag.className = `cl-tag cl-${change.type}`;
    tag.textContent = LABELS[change.type] || change.type;
    li.append(tag, ' ', change.text);
    list.append(li);
  }
  section.append(head, title, list);
  return section;
}

// Füllt den Dialog und zeigt am Knopf einen Punkt, bis die neueste Version gelesen wurde.
export function setupChangelog(button, dialog, storage = localStorage) {
  const body = dialog.querySelector('.cl-body');
  body.replaceChildren(renderEntry(CHANGELOG[0]));
  if (CHANGELOG.length > 1) {
    const older = document.createElement('details');
    older.className = 'cl-older';
    older.innerHTML = '<summary>Earlier versions</summary>';
    for (const entry of CHANGELOG.slice(1)) older.append(renderEntry(entry));
    body.append(older);
  }
  const unseen = storage.getItem(SEEN_KEY) !== LATEST_VERSION;
  button.classList.toggle('has-news', unseen);
  button.addEventListener('click', () => {
    storage.setItem(SEEN_KEY, LATEST_VERSION);
    button.classList.remove('has-news');
  });
}
