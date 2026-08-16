const { SerialPort } = require("serialport");

const BAUD_RATE = Number(process.env.HC05_BAUD) || 9600;
const LISTEN_MS = 5000;

const targetPort = process.argv[2];

async function listPorts() {
    const ports = await SerialPort.list();

    if (ports.length === 0) {
        console.log("No serial ports found on this system.");
        console.log("(Bluetooth SPP ports only appear here once Windows has bound a COM port to the device.)");
        return;
    }

    console.log(`Found ${ports.length} serial port(s):\n`);

    for (const port of ports) {
        console.log(`  ${port.path}`);
        console.log(`    manufacturer : ${port.manufacturer || "(none)"}`);
        console.log(`    pnpId        : ${port.pnpId || "(none)"}`);
        console.log(`    friendlyName : ${port.friendlyName || "(none)"}`);
        console.log(`    serialNumber : ${port.serialNumber || "(none)"}`);
        console.log("");
    }

    console.log("Look for the entry whose pnpId/friendlyName mentions 'BTHENUM' or 'Bluetooth' —");
    console.log("that is the HC-05's Outgoing SPP port. Then run:");
    console.log(`  node scripts/bt-diagnose.js <COMx>`);
}

function testOpen(path) {
    console.log(`Attempting to open ${path} at ${BAUD_RATE} baud...\n`);

    const port = new SerialPort({
        path,
        baudRate: BAUD_RATE,
        autoOpen: false
    });

    port.on("error", (error) => {
        console.error(`[error event] ${error.message}`);
    });

    port.on("close", () => {
        console.log("Port closed.");
    });

    port.open((error) => {
        if (error) {
            console.error(`FAILED to open ${path}:`);
            console.error(`  ${error.message}`);
            console.error("");
            console.error("This is the raw Windows/driver error — compare it against the");
            console.error("troubleshooting steps (e.g. 'File not found' = port doesn't exist,");
            console.error("'Unknown error code 121' = semaphore timeout, no live SPP session).");
            process.exit(1);
        }

        console.log(`Opened ${path} successfully.`);
        console.log(`Listening for ${LISTEN_MS / 1000}s for any data from the module...\n`);

        port.on("data", (data) => {
            console.log(`[data] ${data.length} byte(s): ${data.toString("utf8").trim()} | hex: ${data.toString("hex")}`);
        });

        setTimeout(() => {
            console.log("\nNo more listening — closing port.");
            port.close();
        }, LISTEN_MS);
    });
}

if (!targetPort) {
    listPorts();
} else {
    testOpen(targetPort);
}
