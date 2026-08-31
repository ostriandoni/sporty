const fs = require("fs");
const { XMLParser, XMLBuilder } = require("fast-xml-parser");

const INPUT_FILE = "input.gpx";
const OUTPUT_FILE = "_adjusted.gpx";
const ARGS_START_INDEX = 2;
const ARGS_LENGTH = 1;

function main() {
    const args = process.argv.slice(ARGS_START_INDEX);

    if (args.length !== ARGS_LENGTH) {
        console.log(`
Usage:

    node index.js adjust:<seconds>

Examples:

    node index.js adjust:-30
    node index.js adjust:-15
    node index.js adjust:+30

Meaning:

    -30 = 30 seconds faster per km
    -15 = 15 seconds faster per km
    +30 = 30 seconds slower per km
        `);

        process.exit(1);
    }

    const [command, adjustment] = args[0].split(":");
    const adjustmentSeconds = Number(adjustment);

    if (command !== "adjust") {
        console.error(`Unknown command: ${command}`);
        process.exit(1);
    }

    if (!Number.isFinite(adjustmentSeconds)) {
        console.error("Adjustment must be a number, e.g. -30 or +30");
        process.exit(1);
    }

    adjustGPX(adjustmentSeconds);
}

function adjustGPX(adjustmentSeconds) {
    if (!fs.existsSync(INPUT_FILE)) {
        console.error(`File not found: ${INPUT_FILE}`);
        process.exit(1);
    }

    const outputFile = INPUT_FILE.replace(/\.gpx$/i, OUTPUT_FILE);

    console.log("");
    console.log(`Input file  : ${INPUT_FILE}`);
    console.log(`Adjustment  : ${adjustmentSeconds} sec/km`);
    console.log(`Output file : ${outputFile}`);
    console.log("");

    const xml = fs.readFileSync(INPUT_FILE, "utf8");

    const parser = new XMLParser({
        preserveOrder: true,
        ignoreAttributes: false,
        trimValues: false
    });

    const gpx = parser.parse(xml);

    /*
     * Find all <trkpt> elements safely.
     */
    const trackPoints = [];

    function findTrackPoints(nodes) {
        if (!Array.isArray(nodes)) {
            return;
        }

        for (const node of nodes) {
            // Guard against null, undefined, or primitive values
            if (!node || typeof node !== "object") {
                continue;
            }

            if (node.trkpt) {
                trackPoints.push(node);
            }

            for (const key of Object.keys(node)) {
                if (key !== ":@" && Array.isArray(node[key])) {
                    findTrackPoints(node[key]);
                }
            }
        }
    }

    findTrackPoints(gpx);

    if (trackPoints.length < 2) {
        throw new Error("No sufficient <trkpt> elements found.");
    }

    console.log(`Track points: ${trackPoints.length}`);

    /*
     * Extract coordinates and timestamps.
     */
    const points = trackPoints.map(node => {
        const attributes = node[":@"] || {};
        const lat = Number(attributes["@_lat"]);
        const lon = Number(attributes["@_lon"]);

        const timeNode = node.trkpt?.find(child => child && child.time);

        if (!timeNode) {
            throw new Error("A track point is missing <time>.");
        }

        // Handle preserveOrder object structure: { "#text": "ISO_STRING" }
        const rawTime =
            typeof timeNode.time[0] === "object" && timeNode.time[0] !== null
                ? timeNode.time[0]["#text"]
                : timeNode.time[0];

        const time = new Date(rawTime).getTime();

        if (isNaN(time)) {
            throw new Error(`Invalid date value found: ${rawTime}`);
        }

        return {
            node,
            lat,
            lon,
            originalTime: time
        };
    });

    /*
     * Calculate cumulative distance.
     */
    points[0].distance = 0;

    for (let i = 1; i < points.length; i++) {
        const previous = points[i - 1];
        const current = points[i];

        const distance = haversine(
            previous.lat,
            previous.lon,
            current.lat,
            current.lon
        );

        current.distance = previous.distance + distance;
    }

    const totalDistance = points[points.length - 1].distance;
    const totalDistanceKm = totalDistance / 1000;

    console.log(`Distance    : ${totalDistanceKm.toFixed(2)} km`);

    /*
     * Calculate adjusted timestamps.
     */
    const startTime = points[0].originalTime;

    for (let i = 0; i < points.length; i++) {
        const point = points[i];
        const distanceKm = point.distance / 1000;
        const adjustmentMs = adjustmentSeconds * distanceKm * 1000;
        const newTime = point.originalTime + adjustmentMs;

        if (i > 0) {
            const previous = points[i - 1];
            const previousTime = previous._newTime;
            point._newTime = Math.max(newTime, previousTime + 1);
        } else {
            point._newTime = startTime;
        }
    }

    /*
     * Update <time> nodes in preserved order structure.
     */
    for (const point of points) {
        const timeNode = point.node.trkpt.find(child => child && child.time);
        const isoString = toSafeISOString(point?._newTime);

        if (
            typeof timeNode.time[0] === "object" &&
            timeNode.time[0] !== null &&
            "#text" in timeNode.time[0]
        ) {
            timeNode.time[0]["#text"] = isoString;
        } else {
            timeNode.time[0] = isoString;
        }
    }

    const builder = new XMLBuilder({
        preserveOrder: true,
        ignoreAttributes: false,
        format: false
    });

    const output = builder.build(gpx);

    fs.writeFileSync(outputFile, output, "utf8");

    const totalAdjustmentSeconds = adjustmentSeconds * totalDistanceKm;
    const originalDurationSeconds = (points[points.length - 1].originalTime - points[0].originalTime) / 1000;
    const newDurationSeconds = (points[points.length - 1]._newTime - points[0]._newTime) / 1000;

    console.log("");
    console.log("Completed successfully.");
    console.log(`Original duration : ${formatDuration(originalDurationSeconds)}`);
    console.log(`New duration      : ${formatDuration(newDurationSeconds)}`);
    console.log(
        `Time difference   : ${formatDuration(Math.abs(totalAdjustmentSeconds))} ${
            totalAdjustmentSeconds < 0 ? "faster" : "slower"
        }`
    );
    console.log("");
    console.log(`Created: ${outputFile}`);
    console.log("");
}

function haversine(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const dLat = toRadians(lat2 - lat1);
    const dLon = toRadians(lon2 - lon1);

    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRadians(lat1)) *
            Math.cos(toRadians(lat2)) *
            Math.sin(dLon / 2) ** 2;

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c;
}

function toRadians(degrees) {
    return (degrees * Math.PI) / 180;
}

function formatDuration(seconds) {
    const rounded = Math.round(seconds);
    const hours = Math.floor(rounded / 3600);
    const minutes = Math.floor((rounded % 3600) / 60);
    const secs = rounded % 60;

    if (hours > 0) {
        return (
            `${hours}h ` +
            `${String(minutes).padStart(2, "0")}m ` +
            `${String(secs).padStart(2, "0")}s`
        );
    }

    return `${minutes}m ${String(secs).padStart(2, "0")}s`;
}

function toSafeISOString(val) {
    if (!val) return null;
    const d = new Date(val);
    return !isNaN(d.getTime()) ? d.toISOString() : null;
}

main();
