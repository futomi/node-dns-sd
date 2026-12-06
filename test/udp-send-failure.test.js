'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');

function fixture() {
    const filename = process.env.DNS_SD_SOURCE || path.resolve(__dirname, '../lib/dns-sd.js');
    delete require.cache[require.resolve(filename)];
    const dns = require(filename);
    dns._startListening = () => {
        dns._netif_address_list = ['192.0.2.1'];
        return Promise.resolve();
    };
    dns._stopDiscovery = () => {
        dns._is_discovering = false;
        return Promise.resolve();
    };
    return dns;
}

const unreachable = () => Object.assign(new Error('No route to host'), {
    code: 'EHOSTUNREACH',
    errno: -65,
    syscall: 'send',
    address: '224.0.0.251',
    port: 5353
});

test('a failed multicast send must not kill the process and discovery still resolves', async () => {
    const dns = fixture();
    dns._udp = { setMulticastInterface: () => { } };
    dns._udpSend = () => Promise.reject(unreachable());
    const devices = await dns.discover({ name: '_http._tcp.local', wait: 1 });
    assert.deepEqual(devices, [], 'discovery resolves with no devices instead of crashing');
});

test('a failed send does not abort the per-interface retry attempts', async () => {
    const dns = fixture();
    const attempts = [];
    dns._udpSend = async () => {
        attempts.push(dns.current_interface);
        throw unreachable();
    };
    dns._udp = { setMulticastInterface: address => { dns.current_interface = address; } };
    dns._udp = { setMulticastInterface: address => { dns.current_interface = address; } };
    await dns.discover({ name: '_http._tcp.local', wait: 1 });
    const onFirstInterface = attempts.filter(address => address === '192.0.2.1').length;
    assert.equal(onFirstInterface, 3,
        `all three retry attempts on the interface must still run, got ${JSON.stringify(attempts)}`);
});

test('a stale interface (setMulticastInterface throws) must not kill the process', async () => {
    const dns = fixture();
    dns._udp = { setMulticastInterface: () => { throw new Error('bind: Cannot assign requested address'); } };
    dns._udpSend = () => Promise.resolve();
    const devices = await dns.discover({ name: '_http._tcp.local', wait: 1 });
    assert.deepEqual(devices, [], 'discovery resolves with no devices instead of crashing');
});
