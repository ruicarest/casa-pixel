# Casa Pixel and Home Assistant

The standalone plant tracker runs on GitHub Pages as before. Its equipment markers are navigation links to a local, authenticated Home Assistant panel. Only the local panel gets HA state. The public page never asks for HA credentials, contacts the HA API or sends device data to Supabase. Users need access to their own home network and a signed-in HA administrator account for the private view.

## Installing the local panel

Copy these files from a reviewed revision into a new versioned directory under `/config/www/casa-pixel/`. Keep the relative paths. Files in `www` can be served without authentication, so never put anything private there. Do not copy the repository, .git, house code, cloud configuration, or plant sync scripts.

- ha-panel.js, ha-panel.css, pins.css
- js/scene.js, js/house.js, js/sprites.js, js/iso.js, js/equipment.js, js/ha-state.js

Add the following entry to configuration.yaml. Merge with an existing panel_custom section if necessary. Check the configuration before restarting Core. To update the panel, stage a new directory, update module_url and reload the page after restart. A new path avoids stale browser module caches.

```yaml
panel_custom:
  - name: casa-pixel-panel
    sidebar_title: Casa Pixel
    sidebar_icon: mdi:home-heart
    url_path: casa-pixel
    module_url: /local/casa-pixel/v5/ha-panel.js
    require_admin: true
```

The public navigation target is the standard local Home Assistant hostname. The private panel uses the default drawing from house.js and the same rendering code as the plant tracker. Plant history and layout edits stay in the standalone tracker. No Supabase connection is needed in the panel.

## Using the panel

- Select an icon or a row. A matching entity opens the normal HA controls via its more-info dialog. No tap on the floor plan changes appliance state. The oven selector only accepts sensors.
- The TV marker opens the media player selector. Pick a Cast player for media controls or an Android TV Remote player for its directional pad. Remote keys are available only for a single matching remote on the selected device. Selecting the marker or a player never sends a command.
- The aspirator icon is a fixed map anchor, not a live location. The light is anchored to the desk in the middle room. AC stays in the list until its position is known.
- If the automatic match is ambiguous, pick the right entity in the association menu. Overrides are stored per HA user in the current browser.
- The heater uses the thermostat from the manufacturer's Xiaomi Home integration (`xiaomi_home`). Alarm and child-lock switches are excluded. The detail view shows the room reading and target temperature separately.
- The fridge can link to a Google Keep list. Save the direct note URL and title from the private panel. They are stored through Home Assistant frontend user data, never in the published files. Google Keep manages sharing and login. This is a shortcut, not a sync or import. Clearing the link restores the internal HA list.
- To test the state mapping with Node 22.7+ run `node --test tests/*.mjs`. Serve the public app via HTTP for manual checks of both canvases, plant selection, zoom, and equipment links.
