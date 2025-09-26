let app = new PIXI.Application({
    resizeTo: window,
    backgroundColor: 0x111111
});
document.getElementById("pixi-container").appendChild(app.view);

let zones = [];
let listener = new PIXI.Graphics();

const btnPlayback = document.getElementById("btn-playback");
const btnEdit = document.getElementById("btn-edit");
const btnCancelEdit = document.getElementById("btn-cancel-edit");

// Properties Panel Elements
const propertiesPanel = document.getElementById("properties-panel");
const panelZoneName = document.getElementById("panel-zone-name");
const propNameInput = document.getElementById("prop-name");
const propXInput = document.getElementById("prop-x");
const propYInput = document.getElementById("prop-y");
const propRadiusInput = document.getElementById("prop-radius");
const propVolumeInput = document.getElementById("prop-volume");
const propLoopsContainer = document.getElementById("prop-loops-container");
const propOneshotsContainer = document.getElementById("prop-oneshots-container");


let editMode = false;
let draggingElement = null;
let originalZonesBackup = null; // For cancel functionality
let selectedZone = null;
let isPlaying = false;
let isPanning = false;
let lastPanPosition = { x: 0, y: 0 };

// Fetch config.json from Flask
fetch("/config.json")
    .then(resp => resp.json())
    .then(data => {
        zones = data.zones;
        // Add a master volume to each zone for easier control
        // Pre-load audio loops
        zones.forEach(zone => {
            zone.masterVolume = zone.masterVolume ?? 1.0; // Use existing or default to 1.0
            zone.loops = zone.loops ?? []; // Default to empty array if missing
            zone.oneshots = zone.oneshots ?? []; // Default to empty array if missing

            zone.isListenerInside = false; // State for one-shot trigger
            zone.audioLoops = zone.loops.map(loop => {
                const audio = new Audio(loop.src);
                audio.loop = true;
                audio.volume = 0; // Start with 0 volume
                return audio;
            });
            zone.audioOneshots = zone.oneshots.map(oneshot => {
                const audio = new Audio(oneshot.src);
                audio.loop = false;
                // Volume will be set at play time to account for master volume
                return audio;
            });
        });
        drawZones();
    });

function drawZones() {
    // Create all PIXI objects first without adding them to the stage
    zones.forEach(zone => {
        // Zone Circle
        let circle = new PIXI.Graphics();
        circle.beginFill(0xff5533, 0.3);
        circle.drawCircle(0, 0, zone.radius);
        circle.endFill();
        circle.x = zone.x;
        circle.y = zone.y;
        circle.interactive = true; // Always interactive for right-clicks
        circle.cursor = 'default'; // Default cursor when not in edit mode
        circle.on('pointerdown', (e) => {
            const isLeftClick = e.data.originalEvent.button === 0;
            const isRightClick = e.data.originalEvent.button === 2;

            if (isLeftClick && editMode) {
                selectZoneForEditing(zone);
            } else if (isRightClick) {
                if (!editMode) {
                    toggleEditMode();
                }
                selectZoneForEditing(zone);
            } else if (isLeftClick && !editMode) {
                // Pass the event through to the stage for listener dragging
                app.stage.emit('pointerdown', e);
            }
        });
        zone.pixiCircle = circle;

        // Label
        let label = new PIXI.Text(zone.name, {
            fill: "#ffffff",
            fontSize: 14,
            fontWeight: 'bold'
        });
        label.anchor.set(0.5);
        label.x = zone.x;
        label.y = zone.y;
        zone.pixiLabel = label;

        // --- Edit Handles ---
        // Center Handle
        const centerHandle = new PIXI.Graphics();
        centerHandle.beginFill(0x00aaff);
        centerHandle.drawRect(-5, -5, 10, 10);
        centerHandle.endFill();
        centerHandle.x = zone.x;
        centerHandle.y = zone.y;
        centerHandle.interactive = true;
        centerHandle.cursor = 'move';
        centerHandle.visible = false;
        centerHandle.on('pointerdown', (e) => onDragStart(e, { zone, type: 'center' }));
        zone.centerHandle = centerHandle;

        // Radius Handle
        const radiusHandle = new PIXI.Graphics();
        radiusHandle.beginFill(0x00aaff);
        radiusHandle.drawCircle(0, 0, 6);
        radiusHandle.endFill();
        radiusHandle.x = zone.x + zone.radius;
        radiusHandle.y = zone.y;
        radiusHandle.interactive = true;
        radiusHandle.cursor = 'ew-resize';
        radiusHandle.visible = false;
        radiusHandle.on('pointerdown', (e) => onDragStart(e, { zone, type: 'radius' }));
        zone.radiusHandle = radiusHandle;

        // Line connecting center to radius handle
        const radiusLine = new PIXI.Graphics();
        radiusLine.lineStyle(1, 0x00aaff, 0.5);
        radiusLine.moveTo(zone.x, zone.y);
        radiusLine.lineTo(zone.x + zone.radius, zone.y);
        radiusLine.visible = false;
        zone.radiusLine = radiusLine;
    });

    // Now add them to the stage in a specific order for correct layering
    // 1. Circles (bottom layer)
    zones.forEach(zone => app.stage.addChild(zone.pixiCircle));
    // 2. Labels
    zones.forEach(zone => app.stage.addChild(zone.pixiLabel));
    // 3. Edit handles and lines (top layer)
    zones.forEach(zone => app.stage.addChild(zone.radiusLine, zone.centerHandle, zone.radiusHandle));

    // Listener
    listener.beginFill(0xffffff);
    listener.drawCircle(0, 0, 6);
    listener.endFill();
    listener.x = 50;
    listener.y = 50;
    app.stage.addChild(listener);

    // Disable default right-click context menu on the canvas
    app.view.addEventListener('contextmenu', (e) => e.preventDefault());


    // Enable dragging for listener
    app.stage.interactive = true;
    app.stage.hitArea = app.screen;

    app.stage.on("pointerdown", (e) => {
        // Handle listener placement on left-click
        if (!editMode && e.data.originalEvent.button === 0) {
            const pos = app.stage.toLocal(e.data.global);
            listener.x = pos.x;
            listener.y = pos.y;
            updateVolumes();
        }
    });

    // Add panning listeners
    app.stage.on('pointerdown', (e) => {
        if (e.data.originalEvent.button === 1) { // Middle mouse button
            isPanning = true;
            lastPanPosition.x = e.data.global.x;
            lastPanPosition.y = e.data.global.y;
        }
    });

    app.stage.on("pointerup", onDragEnd);
    app.stage.on("pointerup", (e) => {
        // Specifically stop panning on middle-mouse button release
        if (e.data.originalEvent.button === 1) {
            isPanning = false;
        }
    });
    app.stage.on("pointerupoutside", onDragEnd);

    app.stage.on("pointermove", (e) => {
        // Listener dragging
        if (!editMode && e.data.buttons === 1 && !isPanning) {
            const pos = app.stage.toLocal(e.data.global);
            listener.x = pos.x;
            listener.y = pos.y;
            updateVolumes();
        }
        // Panning
        if (isPanning) {
            const pos = e.data.global;
            const dx = pos.x - lastPanPosition.x;
            const dy = pos.y - lastPanPosition.y;
            app.stage.x += dx;
            app.stage.y += dy;
            lastPanPosition.x = pos.x;
            lastPanPosition.y = pos.y;
            app.renderer.render(app.stage); // Force a render for this frame
        }
        // Edit handle dragging
        if (draggingElement) onDragMove(e);
    });

    updateVolumes(); // Set initial volumes
}

function onDragStart(event, element) {
    if (!editMode) return;
    draggingElement = element;
}

function onDragEnd() {
    if (!draggingElement) return;
    app.stage.off('pointermove', onDragMove);
    draggingElement = null;
}

function onDragMove(event) {
    if (!draggingElement) return;

    const { zone, type } = draggingElement;
    const newPosition = app.stage.toLocal(event.data.global);

    if (type === 'center') {
        zone.x = newPosition.x;
        zone.y = newPosition.y;
    } else if (type === 'radius') {
        const dx = newPosition.x - zone.x;
        const dy = newPosition.y - zone.y;
        zone.radius = Math.sqrt(dx * dx + dy * dy);
    }

    redrawZone(zone);
    updateVolumes();
}

function redrawZone(zone) {
    // Circle
    zone.pixiCircle.clear().beginFill(0xff5533, 0.3).drawCircle(0, 0, zone.radius).endFill();
    zone.pixiCircle.x = zone.x;
    zone.pixiCircle.y = zone.y;

    // Label
    zone.pixiLabel.x = zone.x;
    zone.pixiLabel.y = zone.y;

    // Handles
    zone.centerHandle.x = zone.x;
    zone.centerHandle.y = zone.y;
    zone.radiusHandle.x = zone.x + zone.radius;
    zone.radiusHandle.y = zone.y;
    zone.radiusLine.clear().lineStyle(1, 0x00aaff, 0.5).moveTo(zone.x, zone.y).lineTo(zone.x + zone.radius, zone.y);
}

function toggleEditMode() {
    editMode = !editMode;
    if (editMode) {
        // --- Entering Edit Mode ---
        // Create a deep copy for cancellation
        originalZonesBackup = JSON.parse(JSON.stringify(zones.map(
            // Strip out runtime properties before storing (id is removed)
            ({ name, x, y, radius, loops, oneshots, masterVolume }) =>
                ({ name, x, y, radius, loops, oneshots, masterVolume })
        )));

        btnEdit.textContent = "Save";
        btnCancelEdit.classList.remove("is-hidden");
        btnPlayback.disabled = true;

        zones.forEach(zone => {
            zone.centerHandle.visible = true;
            zone.radiusHandle.visible = true;
            zone.radiusLine.visible = true;
            zone.pixiCircle.cursor = 'pointer';
        });
    } else {
        // --- Exiting Edit Mode (Saving) ---
        closePropertiesPanel();
        btnEdit.textContent = "Edit";
        btnCancelEdit.classList.add("is-hidden");
        btnPlayback.disabled = false;

        zones.forEach(zone => {
            zone.centerHandle.visible = false;
            zone.radiusHandle.visible = false;
            zone.radiusLine.visible = false;
            zone.pixiCircle.cursor = 'default';
        });

        // Exiting edit mode: Save config
        const configToSave = {
            zones: zones.map(({ name, x, y, radius, loops, oneshots, masterVolume }) => ({ name, x, y, radius, loops, oneshots, masterVolume }))
        };
        fetch('/save-config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(configToSave)
        }).then(res => res.json()).then(data => console.log(data.message));
        originalZonesBackup = null;
    }
}

function cancelEditMode() {
    // Restore zones from backup
    zones.forEach((zone, index) => {
        const backupZone = originalZonesBackup[index];
        Object.assign(zone, backupZone); // Copy properties from backup
        redrawZone(zone);
    });

    updateVolumes();
    toggleEditMode(); // This will handle UI state changes and set editMode to false
}

function selectZoneForEditing(zone) {
    selectedZone = zone;
    propertiesPanel.classList.remove("is-hidden");

    // Populate panel
    panelZoneName.textContent = zone.name;
    propNameInput.value = zone.name;
    propXInput.value = zone.x;
    propYInput.value = zone.y;
    propRadiusInput.value = zone.radius;
    propVolumeInput.value = zone.masterVolume;

    // Dynamically create loop & oneshot editors
    populateSoundList(propLoopsContainer, zone.loops, zone);
    populateSoundList(propOneshotsContainer, zone.oneshots, zone);
}

function populateSoundList(container, soundList, zone) {
    container.innerHTML = ''; // Clear previous entries
    if (soundList.length === 0) {
        container.innerHTML = '<p class="is-size-7 has-text-grey">No tracks defined.</p>';
    }

    soundList.forEach((sound, index) => {
        const field = document.createElement('div');
        field.className = 'field';

        const label = document.createElement('label');
        label.className = 'label is-small';
        label.textContent = `Track ${index + 1}`;

        // URL Input
        const urlControl = document.createElement('div');
        urlControl.className = 'control';
        const urlInput = document.createElement('input');
        urlInput.className = 'input is-small';
        urlInput.type = 'text';
        urlInput.value = sound.src;
        urlInput.addEventListener('input', () => {
            const oldSrc = sound.src;
            sound.src = urlInput.value;

            // Re-create the audio object for the loop to apply the new source
            const loopAudio = zone.audioLoops[index];
            const wasPlaying = !loopAudio.paused;
            loopAudio.pause();

            // This part of the code is for loops, but the one-shot editor is not yet implemented.
            // When implementing it, a similar logic would be needed for `zone.audioOneshots`.
            // For now, this only works for the `loops` array.
            const isLoop = zone.audioLoops.includes(loopAudio);
            if (!isLoop) {
                console.warn("Live audio swapping is only implemented for loop tracks.");
                // Re-enable the old audio if it was playing
                if (wasPlaying) loopAudio.play();
                // Revert the src change in the data model
                sound.src = oldSrc;
                return;
            }

            const newAudio = new Audio(sound.src);
            newAudio.loop = true;
            zone.audioLoops[index] = newAudio;

            if (wasPlaying) {
                newAudio.play().catch(e => console.error("Audio play failed:", e));
            }
            updateVolumes();
        });
        urlControl.appendChild(urlInput);

        // Volume Slider
        const volumeControl = document.createElement('div');
        volumeControl.className = 'control mt-1';
        const volumeInput = document.createElement('input');
        volumeInput.className = 'slider is-fullwidth is-small';
        volumeInput.type = 'range';
        volumeInput.min = 0;
        volumeInput.max = 1;
        volumeInput.step = 0.01;
        volumeInput.value = sound.volume;
        volumeInput.addEventListener('input', () => {
            sound.volume = parseFloat(volumeInput.value);
            updateVolumes();
        });
        volumeControl.appendChild(volumeInput);

        field.appendChild(label);
        field.appendChild(urlControl);
        field.appendChild(volumeControl);
        container.appendChild(field);
    });
}

function closePropertiesPanel() {
    propertiesPanel.classList.add("is-hidden");
    selectedZone = null;
    // Clear dynamic content
    propLoopsContainer.innerHTML = '';
    propOneshotsContainer.innerHTML = '';
}

function handlePropertyChanges() {
    if (!selectedZone) return;

    // Live update name
    selectedZone.name = propNameInput.value;
    selectedZone.pixiLabel.text = selectedZone.name;
    panelZoneName.textContent = selectedZone.name;

    // Live update volume
    selectedZone.masterVolume = parseFloat(propVolumeInput.value);
    updateVolumes(); // Recalculate all volumes
}

function handlePositionOrRadiusChange() {
    if (!selectedZone) return;

    selectedZone.x = parseFloat(propXInput.value);
    selectedZone.y = parseFloat(propYInput.value);
    selectedZone.radius = parseFloat(propRadiusInput.value);

    redrawZone(selectedZone);
}

function updateVolumes() {
    zones.forEach(zone => {
        const dx = listener.x - zone.x;
        const dy = listener.y - zone.y;
        const distance = Math.sqrt(dx * dx + dy * dy);
        const gain = Math.max(0, 1 - distance / zone.radius);

        // Check for zone entry to play a one-shot
        const isNowInside = distance < zone.radius;
        if (isNowInside && !zone.isListenerInside) {
            // Listener just entered the zone
            if (zone.audioOneshots && zone.audioOneshots.length > 0) {
                // Pick a random one-shot and play it
                const randomIndex = Math.floor(Math.random() * zone.audioOneshots.length);
                const randomOneshotAudio = zone.audioOneshots[randomIndex];
                const randomOneshotConfig = zone.oneshots[randomIndex];

                randomOneshotAudio.volume = randomOneshotConfig.volume * (zone.masterVolume ?? 1.0);
                randomOneshotAudio.play().catch(e => console.error("One-shot play failed:", e));
            }
        }
        zone.isListenerInside = isNowInside; // Update the state for the next frame

        zone.audioLoops.forEach((audio, index) => {
            const finalVolume = gain * zone.loops[index].volume * (zone.masterVolume ?? 1.0);
            audio.volume = finalVolume;
        });
    });
}

function playAllLoops() {
    zones.forEach(zone => {
        zone.audioLoops.forEach(audio => {
            audio.play().catch(e => console.error("Audio play failed:", e));
        });
    });
}

function pauseAllLoops() {
    zones.forEach(zone => {
        zone.audioLoops.forEach(audio => {
            audio.pause();
        });
    });
}

function togglePlayback() {
    isPlaying = !isPlaying;
    if (isPlaying) {
        playAllLoops();
        btnPlayback.textContent = "Pause";
    } else {
        pauseAllLoops();
        btnPlayback.textContent = "Start";
    }
}

btnPlayback.addEventListener("click", togglePlayback);
btnEdit.addEventListener("click", toggleEditMode);
btnCancelEdit.addEventListener("click", cancelEditMode);

// Listen for live changes in the properties panel
propNameInput.addEventListener('input', handlePropertyChanges);
propVolumeInput.addEventListener('input', handlePropertyChanges);
propXInput.addEventListener('input', handlePositionOrRadiusChange);
propYInput.addEventListener('input', handlePositionOrRadiusChange);
propRadiusInput.addEventListener('input', handlePositionOrRadiusChange);
