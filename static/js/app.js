let app = new PIXI.Application({
    resizeTo: window,
    backgroundColor: 0x111111
});
document.getElementById("pixi-container").appendChild(app.view);

let zones = [];
let listener = new PIXI.Graphics();

const btnStart = document.getElementById("btn-start");
const btnPause = document.getElementById("btn-pause");
const btnEdit = document.getElementById("btn-edit");

let editMode = false;
let draggingElement = null;

// Fetch config.json from Flask
fetch("/config.json")
    .then(resp => resp.json())
    .then(data => {
        zones = data.zones;
        // Pre-load audio loops
        zones.forEach(zone => {
            zone.audioLoops = zone.loops.map(loop => {
                const audio = new Audio(loop.src);
                audio.loop = true;
                audio.volume = 0; // Start with 0 volume
                return audio;
            });
        });
        drawZones();
    });

function drawZones() {
    zones.forEach(zone => {
        // Zone Circle
        let circle = new PIXI.Graphics();
        circle.beginFill(0xff5533, 0.3);
        circle.drawCircle(0, 0, zone.radius);
        circle.endFill();
        circle.x = zone.x;
        circle.y = zone.y;
        zone.pixiCircle = circle;
        app.stage.addChild(circle);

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
        app.stage.addChild(label);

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
        app.stage.addChild(centerHandle);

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
        app.stage.addChild(radiusHandle);

        // Line connecting center to radius handle
        const radiusLine = new PIXI.Graphics();
        radiusLine.lineStyle(1, 0x00aaff, 0.5);
        radiusLine.moveTo(zone.x, zone.y);
        radiusLine.lineTo(zone.x + zone.radius, zone.y);
        radiusLine.visible = false;
        zone.radiusLine = radiusLine;
        app.stage.addChild(radiusLine);
    });

    // Listener
    listener.beginFill(0xffffff);
    listener.drawCircle(0, 0, 6);
    listener.endFill();
    listener.x = 50;
    listener.y = 50;
    app.stage.addChild(listener);

    // Enable dragging for listener
    app.stage.interactive = true;
    app.stage.hitArea = app.screen;

    app.stage.on("pointerdown", (e) => {
        if (editMode) return; // Don't move listener in edit mode
        const pos = e.data.global;
        listener.x = pos.x;
        listener.y = pos.y;
        updateVolumes();
    });

    app.stage.on("pointerup", onDragEnd);
    app.stage.on("pointerupoutside", onDragEnd);

    app.stage.on("pointermove", (e) => {
        // Listener dragging
        if (!editMode && e.target === app.stage && e.data.buttons === 1) {
            const pos = e.data.global;
            listener.x = pos.x;
            listener.y = pos.y;
            updateVolumes();
        }
        // Edit handle dragging
        onDragMove(e);
    });

    updateVolumes(); // Set initial volumes
}

function onDragStart(event, element) {
    if (!editMode) return;
    draggingElement = element;
    app.stage.on('pointermove', onDragMove);
}

function onDragEnd() {
    if (!draggingElement) return;
    app.stage.off('pointermove', onDragMove);
    draggingElement = null;
}

function onDragMove(event) {
    if (!draggingElement) return;

    const { zone, type } = draggingElement;
    const newPosition = event.data.global;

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
    btnEdit.textContent = editMode ? "OK" : "Edit";
    btnStart.disabled = editMode;
    btnPause.disabled = editMode;

    zones.forEach(zone => {
        zone.centerHandle.visible = editMode;
        zone.radiusHandle.visible = editMode;
        zone.radiusLine.visible = editMode;
    });

    if (!editMode) {
        // Exiting edit mode: Save config
        const configToSave = {
            zones: zones.map(({ id, name, x, y, radius, loops, oneshots }) => ({ id, name, x, y, radius, loops, oneshots }))
        };
        fetch('/save-config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(configToSave)
        }).then(res => res.json()).then(data => console.log(data.message));
    }
}

function updateVolumes() {
    zones.forEach(zone => {
        const dx = listener.x - zone.x;
        const dy = listener.y - zone.y;
        const distance = Math.sqrt(dx * dx + dy * dy);
        const gain = Math.max(0, 1 - distance / zone.radius);

        zone.audioLoops.forEach((audio, index) => audio.volume = gain * zone.loops[index].volume);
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

btnStart.addEventListener("click", playAllLoops);
btnPause.addEventListener("click", pauseAllLoops);
btnEdit.addEventListener("click", toggleEditMode);
