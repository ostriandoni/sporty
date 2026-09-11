const fs = require("fs");
const { XMLParser, XMLBuilder } = require("fast-xml-parser");

const INPUT_FILE = "input.gpx";
const OUTPUT_FILE = "_adjusted.gpx";
const ARGS_START_INDEX = 2;
const ARGS_LENGTH = 1;

function main() {
    const args = process.argv.slice(ARGS_START_INDEX);

    if (args.length < ARGS_LENGTH) {
        console.log(`
Usage:

    node index.js adjust:<seconds>
    node index.js phd:<json_or_file>

Examples:

    node index.js adjust:-30
    node index.js phd:laps.json
    node index.js phd:[{"p":"6:12","h":130,"d":1.00}]
        `);
        process.exit(1);
    }

    const input = args.join(" ");

    if (input.startsWith("adjust:")) {
        const adjustmentSeconds = Number(input.substring("adjust:".length));
        if (!Number.isFinite(adjustmentSeconds)) {
            console.error("Adjustment must be a number, e.g. -30 or +30");
            process.exit(1);
        }
        adjustGPX(adjustmentSeconds);
    } else if (input.startsWith("phd:")) {
        const rawArg = input.substring("phd:".length).trim();
        let laps;

        if (fs.existsSync(rawArg)) {
            try {
                const fileContent = fs.readFileSync(rawArg, "utf8");
                laps = JSON.parse(fileContent);
            } catch (err) {
                console.error(`Failed to read or parse JSON file: ${rawArg}`);
                process.exit(1);
            }
        } else {
            try {
                laps = JSON.parse(rawArg);
            } catch (err) {
                console.error("Failed to parse JSON string. Consider using a JSON file instead (e.g. node index.js phd:laps.json)");
                process.exit(1);
            }
        }

        phdGPX(laps);
    } else {
        console.error("Unknown command.");
        process.exit(1);
    }
}

/* -------------------------------------------------------------------------- */
/* XML Namespace Helpers (Works with ns3:, gpxtpx:, or un-namespaced tags)    */
/* -------------------------------------------------------------------------- */

function findChildByLocalName(children, localName) {
    if (!Array.isArray(children)) return null;
    return children.find(child => {
        if (!child || typeof child !== "object") return false;
        const keys = Object.keys(child);
        return keys.some(k => k === localName || k.endsWith(":" + localName));
    });
}

function getChildKey(childObj, localName) {
    if (!childObj || typeof childObj !== "object") return null;
    return Object.keys(childObj).find(k => k === localName || k.endsWith(":" + localName));
}

function getHRFromNode(node) {
    if (!node || !node.trkpt) return null;
    const extensionsNode = findChildByLocalName(node.trkpt, "extensions");
    if (!extensionsNode) return null;

    const extKey = getChildKey(extensionsNode, "extensions");
    const extensionsArr = extensionsNode[extKey];
    if (!Array.isArray(extensionsArr)) return null;

    const tpeNode = findChildByLocalName(extensionsArr, "TrackPointExtension");
    if (!tpeNode) return null;

    const tpeKey = getChildKey(tpeNode, "TrackPointExtension");
    const tpeArr = tpeNode[tpeKey];
    if (!Array.isArray(tpeArr)) return null;

    const hrNode = findChildByLocalName(tpeArr, "hr");
    if (!hrNode) return null;

    const hrKey = getChildKey(hrNode, "hr");
    const hrVal = hrNode[hrKey]?.[0];

    const rawVal = typeof hrVal === "object" && hrVal !== null ? hrVal["#text"] : hrVal;
    return rawVal !== undefined && rawVal !== null ? Number(rawVal) : null;
}

function setHRInNode(node, newHR) {
    if (!node || !node.trkpt) return;
    const extensionsNode = findChildByLocalName(node.trkpt, "extensions");
    if (!extensionsNode) return;

    const extKey = getChildKey(extensionsNode, "extensions");
    const extensionsArr = extensionsNode[extKey];
    if (!Array.isArray(extensionsArr)) return;

    const tpeNode = findChildByLocalName(extensionsArr, "TrackPointExtension");
    if (!tpeNode) return;

    const tpeKey = getChildKey(tpeNode, "TrackPointExtension");
    const tpeArr = tpeNode[tpeKey];
    if (!Array.isArray(tpeArr)) return;

    const hrNode = findChildByLocalName(tpeArr, "hr");
    if (!hrNode) return;

    const hrKey = getChildKey(hrNode, "hr");
    if (typeof hrNode[hrKey][0] === "object" && hrNode[hrKey][0] !== null) {
        hrNode[hrKey][0]["#text"] = String(newHR);
    } else {
        hrNode[hrKey][0] = String(newHR);
    }
}

function updateTimeNode(timeNode, timeMs) {
    const isoString = toSafeISOString(timeMs);
    if (!isoString || !timeNode || !timeNode.time) return;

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

function toSafeISOString(val) {
    if (!val) return null;
    const d = new Date(val);
    return !isNaN(d.getTime()) ? d.toISOString() : null;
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

function generateLapHR(targetHR, originalHRs) {
    if (!originalHRs.length) {
        return [];
    }

    const originalAvg =
        originalHRs.reduce((sum, hr) => sum + hr, 0) /
        originalHRs.length;

    const values = originalHRs.map(hr => targetHR + (hr - originalAvg));

    const rounded = values.map(Math.round);

    let difference =
        Math.round(targetHR * rounded.length) -
        rounded.reduce((sum, hr) => sum + hr, 0);

    let index = 0;

    while (difference !== 0) {
        if (difference > 0) {
            rounded[index]++;
            difference--;
        } else {
            rounded[index]--;
            difference++;
        }

        index++;
        if (index >= rounded.length) {
            index = 0;
        }
    }

    return rounded;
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

    const trackPoints = [];

    function findTrackPoints(nodes) {
        if (!Array.isArray(nodes)) return;

        for (const node of nodes) {
            if (!node || typeof node !== "object") continue;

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

    const points = trackPoints.map(node => {
        const attributes = node[":@"] || {};
        const lat = Number(attributes["@_lat"]);
        const lon = Number(attributes["@_lon"]);

        const timeNode = node.trkpt?.find(child => child && child.time);

        if (!timeNode) {
            throw new Error("A track point is missing <time>.");
        }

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

    for (const point of points) {
        const timeNode = point.node.trkpt.find(child => child && child.time);
        updateTimeNode(timeNode, point?._newTime);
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

function phdGPX(laps) {
    if (!Array.isArray(laps) || laps.length === 0) {
        throw new Error("Invalid PHD lap data.");
    }

    console.log("");
    console.log("PHD target:");

    laps.forEach((lap, index) => {
        console.log(
            `Lap ${index + 1}: ` +
            `${lap.d} km @ ${lap.p}/km, ` +
            `HR ${lap.h}`
        );
    });

    console.log("");

    const xml = fs.readFileSync(INPUT_FILE, "utf8");

    const parser = new XMLParser({
        preserveOrder: true,
        ignoreAttributes: false,
        trimValues: false
    });
    const gpx = parser.parse(xml);
    const trackPoints = [];

    function findTrackPoints(nodes) {
        if (!Array.isArray(nodes)) return;

        for (const node of nodes) {
            if (!node || typeof node !== "object") continue;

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

    const points = trackPoints.map(node => {
        const attributes = node[":@"] || {};
        const lat = Number(attributes["@_lat"]);
        const lon = Number(attributes["@_lon"]);
        const timeNode = node.trkpt.find(child => child && child.time);

        if (!timeNode) {
            throw new Error("Track point missing <time>.");
        }

        const rawTime =
            typeof timeNode.time[0] === "object" && timeNode.time[0] !== null
                ? timeNode.time[0]["#text"]
                : timeNode.time[0];

        const originalTime = new Date(rawTime).getTime();

        if (isNaN(originalTime)) {
            throw new Error(`Invalid date value found: ${rawTime}`);
        }

        return {
            node,
            lat,
            lon,
            originalTime,
            originalHR: getHRFromNode(node)
        };
    });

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

    function paceToSeconds(pace) {
        const [minutes, seconds] = pace.split(":").map(Number);
        return minutes * 60 + seconds;
    }

    const gpxTotalDistanceKm = points[points.length - 1].distance / 1000;
    let cumulativeTargetDistance = 0;

    for (let i = 0; i < laps.length; i++) {
        const lap = laps[i];
        lap._paceSeconds = paceToSeconds(lap.p);
        lap._startDistance = cumulativeTargetDistance;

        if (i === laps.length - 1) {
            // Expand final lap to cover the rest of the GPX track smoothly
            const remainingGpxDist = Math.max(Number(lap.d), gpxTotalDistanceKm - cumulativeTargetDistance);
            lap._actualDistance = remainingGpxDist;
            cumulativeTargetDistance += remainingGpxDist;
        } else {
            lap._actualDistance = Number(lap.d);
            cumulativeTargetDistance += Number(lap.d);
        }

        lap._endDistance = cumulativeTargetDistance;
    }

    const lapPointGroups = laps.map(() => []);

    for (const point of points) {
        const distanceKm = point.distance / 1000;
        for (let i = 0; i < laps.length; i++) {
            if (
                distanceKm >= laps[i]._startDistance &&
                (i === laps.length - 1 || distanceKm < laps[i]._endDistance)
            ) {
                lapPointGroups[i].push(point);
                break;
            }
        }
    }

    const lapHRValues = laps.map((lap, index) => {
        const originalHRs = lapPointGroups[index]
            .map(point => point.originalHR)
            .filter(hr => Number.isFinite(hr) && hr > 0);

        return generateLapHR(
            Number(lap.h),
            originalHRs.length ? originalHRs : [Number(lap.h)]
        );
    });

    let currentTargetTimeMs = points[0].originalTime;

    for (let lapIndex = 0; lapIndex < laps.length; lapIndex++) {
        const lap = laps[lapIndex];
        const group = lapPointGroups[lapIndex];

        if (!group || group.length === 0) continue;

        const targetLapDurationMs = lap._actualDistance * lap._paceSeconds * 1000;
        const firstPointOrigTime = group[0].originalTime;
        const lastPointOrigTime = group[group.length - 1].originalTime;
        const origLapDurationMs = lastPointOrigTime - firstPointOrigTime;

        const scaleRatio = origLapDurationMs > 0 ? targetLapDurationMs / origLapDurationMs : 1;

        for (let ptIdx = 0; ptIdx < group.length; ptIdx++) {
            const point = group[ptIdx];

            const origElapsedInLap = point.originalTime - firstPointOrigTime;
            point._newTime = currentTargetTimeMs + origElapsedInLap * scaleRatio;

            const generatedHR = lapHRValues[lapIndex][ptIdx];
            if (generatedHR !== undefined) {
                setHRInNode(point.node, generatedHR);
            }

            const timeNode = point.node.trkpt.find(child => child && child.time);
            updateTimeNode(timeNode, point._newTime);
        }

        currentTargetTimeMs += targetLapDurationMs;
    }

    const builder = new XMLBuilder({
        preserveOrder: true,
        ignoreAttributes: false,
        format: false
    });

    const output = builder.build(gpx);
    const outputFile = INPUT_FILE.replace(/\.gpx$/i, "_phd.gpx");

    fs.writeFileSync(outputFile, output, "utf8");

    for (const lap of laps) {
        delete lap._paceSeconds;
        delete lap._startDistance;
        delete lap._endDistance;
        delete lap._actualDistance;
    }

    console.log("");
    console.log("PHD completed successfully.");
    console.log(`Created: ${outputFile}`);
    console.log("");
}

main();