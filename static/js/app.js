let app = new PIXI.Application({
    resizeTo: window,
    backgroundColor: 0x111111
});
document.getElementById("pixi-container").appendChild(app.view);

let zones = [];
let listener = new PIXI.Graphics();

const masterVolumeSlider = document.getElementById("master-volume-slider");
const btnPlayback = document.getElementById("btn-playback");
const btnAddZone = document.getElementById("btn-add-zone"); // Add this button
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
const propSoundsContainer = document.getElementById("prop-sounds-container");
const btnRemoveZone = document.getElementById("btn-remove-zone");
const btnAddSound = document.getElementById("btn-add-sound");


let editMode = false;
let draggingElement = null;
let originalZonesBackup = null; // For cancel functionality
let selectedZone = null;
let globalMasterVolume = 1.0;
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
            zone.sounds = zone.sounds ?? []; // Default to empty array if missing

            zone.isListenerInside = false; // State for one-shot trigger
            zone.audioObjects = zone.sounds.map(sound => {
                // Provide defaults for new properties if they are missing from config
                sound.restartOnEnter = sound.restartOnEnter ?? false;
                sound.startTime = sound.startTime ?? 0;
                sound.fadeDuration = sound.fadeDuration ?? 0; // Default to 0 for no fade

                const audio = new Audio(sound.src);
                audio.loop = sound.looping;
                audio.volume = 0; // Start with 0 volume
                // Set start time once metadata is loaded
                audio.addEventListener('loadedmetadata', () => {
                    audio.currentTime = sound.startTime;
                });
                return audio;
            });
        });
        drawZones();
    });

/**
 * Creates all the necessary PIXI objects for a single zone and adds them to the stage.
 * @param {object} zone - The zone data object.
 */
function createAndDrawZoneObjects(zone) {
    // Zone Circle
    let circle = new PIXI.Graphics();
    circle.beginFill(0xff5533, 0.3);
    circle.drawCircle(0, 0, zone.radius);
    circle.endFill();
    circle.x = zone.x;
    circle.y = zone.y;
    circle.interactive = true;
    circle.cursor = editMode ? 'pointer' : 'default';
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
            app.stage.emit('pointerdown', e);
        }
    });
    zone.pixiCircle = circle;

    // Label
    let label = new PIXI.Text(zone.name, { fill: "#ffffff", fontSize: 14, fontWeight: 'bold' });
    label.anchor.set(0.5);
    label.x = zone.x;
    label.y = zone.y;
    zone.pixiLabel = label;

    // Edit Handles
    const centerHandle = new PIXI.Graphics().beginFill(0x00aaff).drawRect(-5, -5, 10, 10).endFill();
    centerHandle.x = zone.x;
    centerHandle.y = zone.y;
    centerHandle.interactive = true;
    centerHandle.cursor = 'move';
    centerHandle.visible = editMode;
    centerHandle.on('pointerdown', (e) => {
        if (editMode) {
            selectZoneForEditing(zone);
            onDragStart(e, { zone, type: 'center' });
        }
    });
    zone.centerHandle = centerHandle;

    const radiusHandle = new PIXI.Graphics().beginFill(0x00aaff).drawCircle(0, 0, 6).endFill();
    radiusHandle.x = zone.x + zone.radius;
    radiusHandle.y = zone.y;
    radiusHandle.interactive = true;
    radiusHandle.cursor = 'ew-resize';
    radiusHandle.visible = editMode;
    radiusHandle.on('pointerdown', (e) => {
        if (editMode) {
            selectZoneForEditing(zone);
            onDragStart(e, { zone, type: 'radius' });
        }
    });
    zone.radiusHandle = radiusHandle;

    const radiusLine = new PIXI.Graphics();
    zone.radiusLine = radiusLine; // redrawZone will draw it
}

function drawZones() {
    // Create all PIXI objects first without adding them to the stage
    zones.forEach(zone => {
        // This function creates all the PIXI objects for the zone.
        createAndDrawZoneObjects(zone);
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
    updatePropertiesPanelValues(zone);
    updateVolumes();
}

/**
 * If the properties panel is open for a given zone, this updates its input fields.
 * @param {object} zone The zone whose properties might be displayed.
 */
function updatePropertiesPanelValues(zone) {
    if (selectedZone !== zone || propertiesPanel.classList.contains('is-hidden')) return;
    propXInput.value = Math.round(zone.x);
    propYInput.value = Math.round(zone.y);
    propRadiusInput.value = Math.round(zone.radius);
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

/**
 * Warns the user before they leave the page if they are in edit mode.
 * @param {BeforeUnloadEvent} e The event object.
 */
const handleBeforeUnload = (e) => {
    e.preventDefault();
    e.returnValue = ''; // Required for legacy browsers
};

function toggleEditMode() {
    editMode = !editMode;
    if (editMode) {
        // --- Entering Edit Mode ---
        // Create a deep copy for cancellation
        originalZonesBackup = JSON.parse(JSON.stringify(zones.map(
            // Strip out runtime properties before storing
            ({ name, x, y, radius, sounds, masterVolume }) =>
                ({ name, x, y, radius, sounds, masterVolume })
        )));

        btnEdit.textContent = "OK";
        btnAddZone.classList.remove("is-hidden");
        btnCancelEdit.classList.remove("is-hidden");
        btnPlayback.disabled = true;
        window.addEventListener('beforeunload', handleBeforeUnload);

        zones.forEach(zone => {
            zone.centerHandle.visible = true;
            zone.radiusHandle.visible = true;
            zone.radiusLine.visible = true;
            zone.pixiCircle.cursor = 'pointer';
            redrawZone(zone); // Draw the line immediately
        });
    } else {
        // --- Exiting Edit Mode (Saving) ---
        closePropertiesPanel();
        btnEdit.textContent = "Edit";
        btnAddZone.classList.add("is-hidden");
        btnCancelEdit.classList.add("is-hidden");
        btnPlayback.disabled = false;
        window.removeEventListener('beforeunload', handleBeforeUnload);

        zones.forEach(zone => {
            zone.centerHandle.visible = false;
            zone.radiusHandle.visible = false;
            zone.radiusLine.visible = false;
            zone.pixiCircle.cursor = 'default';
        });

        // Exiting edit mode: Save config
        const configToSave = {
            zones: zones.map(({ name, x, y, radius, sounds, masterVolume }) => ({ name, x, y, radius, sounds, masterVolume }))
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
    // First, remove all current PIXI objects from the stage
    zones.forEach(zone => {
        app.stage.removeChild(
            zone.pixiCircle,
            zone.pixiLabel,
            zone.radiusLine,
            zone.centerHandle,
            zone.radiusHandle
        );
    });

    // Create a fresh zones array from the backup
    zones = JSON.parse(JSON.stringify(originalZonesBackup));

    // Re-initialize runtime properties and PIXI objects for each restored zone
    zones.forEach(zone => {
        zone.isListenerInside = false;
        zone.audioObjects = zone.sounds.map(sound => new Audio(sound.src)); // Simplified for restoration
        createAndDrawZoneObjects(zone);
        app.stage.addChild(zone.pixiCircle, zone.pixiLabel, zone.radiusLine, zone.centerHandle, zone.radiusHandle);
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
    propXInput.value = Math.round(zone.x);
    propYInput.value = Math.round(zone.y);
    propRadiusInput.value = Math.round(zone.radius);
    propVolumeInput.value = zone.masterVolume;

    // Dynamically create sound editors
    populateSoundList(propSoundsContainer, zone.sounds, zone);
}

function handleAddZone() {
    if (!editMode) return;

    // Calculate center of the current viewport in world coordinates
    const viewCenterX = -app.stage.x + app.renderer.width / 2;
    const viewCenterY = -app.stage.y + app.renderer.height / 2;

    const newZone = {
        name: `New Zone ${zones.length + 1}`,
        x: viewCenterX,
        y: viewCenterY,
        radius: 150,
        masterVolume: 1.0,
        sounds: [],
        // Runtime properties
        isListenerInside: false,
        audioObjects: []
    };

    createAndDrawZoneObjects(newZone);

    // Add new PIXI objects to the stage in correct order
    app.stage.addChild(newZone.pixiCircle, newZone.pixiLabel, newZone.radiusLine, newZone.centerHandle, newZone.radiusHandle);
    redrawZone(newZone); // Correctly draw the line

    zones.push(newZone);
    selectZoneForEditing(newZone);
}

function handleRemoveZone() {
    if (!selectedZone || !editMode) return;

    const zoneToRemove = selectedZone;
    const index = zones.findIndex(z => z === zoneToRemove);

    if (index > -1) {
        // Remove PIXI objects from stage
        app.stage.removeChild(zoneToRemove.pixiCircle, zoneToRemove.pixiLabel, zoneToRemove.radiusLine, zoneToRemove.centerHandle, zoneToRemove.radiusHandle);
        // Remove from data array
        zones.splice(index, 1);
        closePropertiesPanel();
    }
}

function handleAddSoundTrack() {
    if (!selectedZone) return;

    const newSound = {
        src: "/static/audio/placeholder.mp3",
        volume: 0.7,
        looping: true,
        distanceBasedVolume: true,
        triggerOnEnter: false,
        restartOnEnter: false,
        startTime: 0,
        fadeDuration: 0.5
    };

    // Add to the data array
    selectedZone.sounds.push(newSound);

    // Create the runtime audio object
    const audio = new Audio(newSound.src);
    audio.loop = newSound.looping;
    audio.volume = 0;
    audio.addEventListener('loadedmetadata', () => {
        audio.currentTime = newSound.startTime;
    });
    selectedZone.audioObjects.push(audio);

    // Refresh the UI
    populateSoundList(propSoundsContainer, selectedZone.sounds, selectedZone);
}

function populateSoundList(container, soundList, zone) { // soundList is now zone.sounds
    container.innerHTML = ''; // Clear previous entries
    if (soundList.length === 0) {
        container.innerHTML = '<p class="is-size-7 has-text-grey">No tracks defined.</p>';
    }

    soundList.forEach((sound, index) => {
        const field = document.createElement('div'); // This is the main container for one sound's UI
        field.className = 'field box p-3 mt-3'; // Using a 'box' for better separation

        const label = document.createElement('label');
        label.className = 'label is-small';
        label.textContent = `Track ${index + 1}`;

        // URL Input
        const urlControl = document.createElement('div');
        urlControl.className = 'field has-addons'; // Group input and remove button

        // Control for the input itself
        const urlInputControl = document.createElement('div');
        urlInputControl.className = 'control is-expanded';

        // Control for the remove button
        const removeBtnControl = document.createElement('div');
        removeBtnControl.className = 'control';
        const removeButton = document.createElement('button');
        removeButton.className = 'button is-danger is-small';
        removeButton.innerHTML = '&times;'; // A simple 'x'
        removeButton.title = 'Remove this track';
        removeButton.addEventListener('click', () => {
            // Stop audio, remove from data arrays, and refresh UI
            zone.audioObjects[index].pause();
            zone.sounds.splice(index, 1);
            zone.audioObjects.splice(index, 1);
            populateSoundList(container, soundList, zone);
        });
        removeBtnControl.appendChild(removeButton);

        urlControl.className = 'control';
        const urlInput = document.createElement('input');
        urlInput.className = 'input is-small';
        urlInput.type = 'text';
        urlInput.value = sound.src;
        urlInput.addEventListener('input', () => {
            const oldSrc = sound.src;
            sound.src = urlInput.value;

            // Re-create the audio object to apply the new source
            const audioObject = zone.audioObjects[index];
            const wasPlaying = !audioObject.paused;
            audioObject.pause();

            const newAudio = new Audio(sound.src);
            newAudio.loop = sound.looping;
            zone.audioObjects[index] = newAudio;

            if (wasPlaying) {
                newAudio.play().catch(e => console.error("Audio play failed:", e));
            }
            updateVolumes();
        });
        urlInputControl.appendChild(urlInput);
        urlControl.appendChild(urlInputControl);
        urlControl.appendChild(removeBtnControl);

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

        // Boolean Checkboxes
        const optionsContainer = document.createElement('div');
        optionsContainer.className = 'mt-2'; // A container for all options below volume

        const createCheckbox = (labelText, property) => {
            const control = document.createElement('div'); // Each control is a div for block layout
            control.className = 'control';
            const label = document.createElement('label');
            label.className = 'checkbox is-small';
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.checked = sound[property];
            checkbox.addEventListener('change', () => {
                sound[property] = checkbox.checked;
                // Special handling for loop change
                if (property === 'looping') {
                    zone.audioObjects[index].loop = checkbox.checked;
                }
            });
            label.appendChild(checkbox);
            label.append(` ${labelText}`);
            control.appendChild(label);
            return control;
        };

        optionsContainer.appendChild(createCheckbox('Looping', 'looping'));
        optionsContainer.appendChild(createCheckbox('Distance Volume', 'distanceBasedVolume'));
        optionsContainer.appendChild(createCheckbox('Trigger on Enter', 'triggerOnEnter'));
        optionsContainer.appendChild(createCheckbox('Restart on Enter', 'restartOnEnter'));

        // Helper to create a labeled number input field
        const createNumberInput = (labelText, property, step) => {
            const container = document.createElement('div');
            container.className = 'field mt-2';
            const label = document.createElement('label');
            label.className = 'label is-small';
            label.textContent = labelText;
            const control = document.createElement('div');
            control.className = 'control';
            const input = document.createElement('input');
            input.className = 'input is-small';
            input.type = 'number';
            input.step = step;
            input.value = sound[property];
            input.addEventListener('input', () => {
                sound[property] = parseFloat(input.value) || 0;
            });
            control.appendChild(input);
            container.appendChild(label);
            container.appendChild(control);
            return container;
        };

        // Start Time Input
        const startTimeInput = createNumberInput('Start Time (s)', 'startTime', '0.1');
        optionsContainer.appendChild(startTimeInput);

        // Fade Duration Input
        const fadeDurationInput = createNumberInput('Fade Duration (s)', 'fadeDuration', '0.1');
        optionsContainer.appendChild(fadeDurationInput);


        field.appendChild(label);
        field.appendChild(urlControl);
        field.appendChild(volumeControl);
        field.appendChild(optionsContainer);
        container.appendChild(field);
    });
}

function closePropertiesPanel() {
    propertiesPanel.classList.add("is-hidden");
    selectedZone = null;
    // Clear dynamic content
    propSoundsContainer.innerHTML = '';
}

function handlePropertyChanges() {
    if (!selectedZone) return;

    // Live update name
    selectedZone.name = propNameInput.value;
    selectedZone.pixiLabel.text = selectedZone.name; // This is already here, but good to confirm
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

function fadeAudio(audio, targetVolume, duration) {
    // Clear any existing fade interval for this audio object
    if (audio.fadeInterval) {
        clearInterval(audio.fadeInterval);
    }

    const startVolume = audio.volume;
    const stepTime = 20; // ms per step
    const totalSteps = duration > 0 ? Math.max(1, Math.floor(duration * 1000 / stepTime)) : 1;
    const volumeStep = (targetVolume - startVolume) / totalSteps;

    if (totalSteps === 1) {
        audio.volume = targetVolume;
        return;
    }

    audio.fadeInterval = setInterval(() => {
        audio.volume = Math.max(0, Math.min(1, audio.volume + volumeStep));
        if (Math.abs(audio.volume - targetVolume) < Math.abs(volumeStep)) {
            audio.volume = targetVolume;
            clearInterval(audio.fadeInterval);
            audio.fadeInterval = null;
        }
    }, stepTime);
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
            // --- Listener just entered the zone ---
            // Find all sounds that should trigger on enter
            zone.sounds.forEach((sound, index) => {
                const audio = zone.audioObjects[index];
                if (sound.triggerOnEnter) {
                    audio.currentTime = sound.startTime;
                    // Start at 0 volume and fade in
                    audio.volume = 0;
                    audio.play().catch(e => console.error("Trigger-on-enter play failed:", e));
                } else if (sound.restartOnEnter) {
                    // For sounds that should restart but don't trigger (e.g., background loops)
                    audio.currentTime = sound.startTime;
                }
            });
        }
        zone.isListenerInside = isNowInside; // Update the state for the next frame

        // Update volume for all sounds based on their properties
        zone.sounds.forEach((sound, index) => {
            const audio = zone.audioObjects[index];
            const soundGain = sound.distanceBasedVolume ? gain : (isNowInside ? 1 : 0);
            const finalVolume = soundGain * sound.volume * (zone.masterVolume ?? 1.0) * globalMasterVolume;
            const fadeDuration = sound.fadeDuration ?? 0;

            // Adjust volume for looping sounds, or for any non-looping sound that is currently playing.
            if (sound.looping || !audio.paused) {
                // If fade is enabled and volume is changing, fade it. Otherwise, set it directly.
                if (fadeDuration > 0 && audio.volume !== finalVolume) {
                    fadeAudio(audio, finalVolume, fadeDuration);
                } else if (fadeDuration === 0) {
                    audio.volume = finalVolume;
                }
            }
        });
    });
}

function playAllLoops() {
    zones.forEach(zone => {
        zone.sounds.forEach((sound, index) => {
            if (sound.looping) {
                const audio = zone.audioObjects[index];
                audio.play().catch(e => console.error("Audio play failed:", e));
            }
        });
    });
}

function pauseAllLoops() {
    zones.forEach(zone => {
        zone.audioObjects.forEach(audio => {
            if (audio.fadeInterval) {
                clearInterval(audio.fadeInterval);
                audio.fadeInterval = null;
            }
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

masterVolumeSlider.addEventListener('input', () => {
    globalMasterVolume = parseFloat(masterVolumeSlider.value);
    updateVolumes();
});

btnPlayback.addEventListener("click", togglePlayback);
btnAddZone.addEventListener("click", handleAddZone);
btnEdit.addEventListener("click", toggleEditMode);
btnCancelEdit.addEventListener("click", cancelEditMode);
btnRemoveZone.addEventListener("click", handleRemoveZone);
btnAddSound.addEventListener("click", handleAddSoundTrack);

// Listen for live changes in the properties panel
propNameInput.addEventListener('input', handlePropertyChanges);
propVolumeInput.addEventListener('input', handlePropertyChanges);
propXInput.addEventListener('input', handlePositionOrRadiusChange);
propYInput.addEventListener('input', handlePositionOrRadiusChange);
propRadiusInput.addEventListener('input', handlePositionOrRadiusChange);
