const readLine = require('readline');

function createCli(){
    const rl = readLine.createInterface({input: process.stdin , output: process.stdout}) ;
    const ask = (q)=> new Promise((res)=> rl.question(q , res)) ;
    return {rl , ask}
}

function printPeers(peers) {
    console.log("\nPeers:");
    if (!peers.length) {
        console.log("  (none yet)");
        return;
    }
    peers.forEach((p, i) => {
        console.log(`  [${i}] ${p.username} @ ${p.ip}:${p.chatPort}`);
    });
    console.log("");
}

module.exports = {createCli , printPeers}