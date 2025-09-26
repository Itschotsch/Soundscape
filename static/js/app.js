let app = new PIXI.Application({
    resizeTo: window,
    backgroundColor: 0x111111
});
document.getElementById("pixi-container").appendChild(app.view);

let zones = [];
let listener = new PIXI.Graphics();

const btnStart = document.getElementById("btn-start");
const btnPause = document.getElementById("btn-pause");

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
        let circle = new PIXI.Graphics();
        circle.beginFill(0xff5533, 0.3);
        circle.drawCircle(0, 0, zone.radius);
        circle.endFill();
        circle.x = zone.x;
        circle.y = zone.y;
        app.stage.addChild(circle);

        // Label
        let label = new PIXI.Text(zone.name, {
            fill: "#ffffff",
            fontSize: 12
        });
        label.x = zone.x - zone.radius / 2;
        label.y = zone.y - zone.radius / 2;
        app.stage.addChild(label);
    });

    // Listener
    listener.beginFill(0xffffff);
    listener.drawCircle(0, 0, 6);
    listener.endFill();
    listener.x = 50;
    listener.y = 50;
    app.stage.addChild(listener);

    // Enable dragging
    let dragging = false;
    app.stage.interactive = true;
    app.stage.hitArea = app.screen;

    app.stage.on("pointerdown", (e) => {
        dragging = true;
        const pos = e.data.global;
        listener.x = pos.x;
        listener.y = pos.y;
        updateVolumes();
    });

    app.stage.on("pointerup", () => dragging = false);
    app.stage.on("pointerupoutside", () => dragging = false);

    app.stage.on("pointermove", (e) => {
        if (dragging) {
            const pos = e.data.global;
            listener.x = pos.x;
            listener.y = pos.y;
            updateVolumes();
        }
    });

    updateVolumes(); // Set initial volumes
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
