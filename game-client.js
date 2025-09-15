// --- Multiplayer 3D Terrain Game Client ---

// Socket.io connection
let socket = null;
let isConnected = false;
let roomId = null;
let playerId = null;
let playerName = '';

// Game state
let scene, camera, renderer, canvas;
let clock = new THREE.Clock();

// Multiplayer state
let otherPlayers = new Map();
let multiplayerBlocks = new Map();
let multiplayerProjectiles = new Map();
let multiplayerBots = new Map();

// Original game variables (adapted for multiplayer)
const TERRAIN_CONFIG = {
    CHUNK_SIZE: 8,
    WORLD_HEIGHT: 256,
    BASE_HEIGHT: 10,
    HEIGHT_VARIATION: 8,
    TERRAIN_SCALE: 2,
    MIN_HEIGHT: 5.0,
    MAX_HEIGHT: 25.0,
    CONTINENT_FREQUENCY: 0.02,
    HILL_FREQUENCY: 0.08,
    DETAIL_FREQUENCY: 0.25,
    CHUNK_LOAD_RADIUS: 5,
    CHUNK_UNLOAD_RADIUS: 5,
    BLOCKS_PER_CHUNK: 8
};

const COLLISION_CONFIG = {
    USE_ORGANIC_COLLISION: true,
    COLLISION_SAMPLES: 4,
    COLLISION_MARGIN: 0.1,
    MAX_COLLISION_DISTANCE: 5.0,
    VERTICAL_SAMPLES: 8,
    DEBUG_HELPERS: false
};

const GUN_CONFIG = {
    FIRE_RATE: 500,
    PROJECTILE_SPEED: 30,
    PROJECTILE_LIFETIME: 2.0,
    RECOIL_RECOVERY_SPEED: 0.0,
    RECOIL_MULTIPLIER: 7.9,
    MAX_AMMO: 8,
    RELOAD_TIME: 1.2,
    MUZZLE_FLASH_DURATION: 0.15,
    SHELL_EJECT_FORCE: 2.0
};

// Player state
const player = {
    position: new THREE.Vector3(0, 15, 0),
    velocity: new THREE.Vector3(0, 0, 0),
    height: 1.9,
    radius: 0.3,
    isOnGround: false,
    isSliding: false,
    slideTime: 0,
    health: 100,
    maxHealth: 100,
    lastDamageTime: 0,
    stuckFrames: 0,
    color: 0x3498db
};

// Building and shooting system
let buildDistance = 5;
let blockCount = 0;
let placedBlocks = [];
let isBuilding = false;
let isRemoving = false;
const MAX_BLOCKS = 30;
let lastPlacedPosition = null;
let previewMesh = null;
let previewMaterial = null;

let gunGroup, projectiles = [];
let currentAmmo = GUN_CONFIG.MAX_AMMO;
let maxAmmo = GUN_CONFIG.MAX_AMMO;
let isReloading = false;
let lastShotTime = 0;
let recoilIndex = 0;
let accumulatedRecoil = {x: 0, y: 0};
let timeSinceLastShot = 0;
let cameraRecoilOffset = new THREE.Vector3();
let gunRecoilOffset = new THREE.Vector3();
let muzzleFlash = null;
let muzzleFlashTime = 0;

let mode = 'BUILD';
const keys = {};
let yaw = 0, pitch = 0;
let isPointerLocked = false;
let gameStarted = false;

// UI elements
const joinModal = document.getElementById('joinModal');
const playerNameInput = document.getElementById('playerName');
const joinButton = document.getElementById('joinButton');
const connectionStatus = document.getElementById('connectionStatus');
const playerList = document.getElementById('playerList');
const playersContainer = document.getElementById('playersContainer');
const chatContainer = document.getElementById('chatContainer');
const chatMessages = document.getElementById('chatMessages');
const chatInput = document.getElementById('chatInput');
const crosshair = document.getElementById('crosshair');
const modeLabel = document.getElementById('modeLabel');
const distanceLabel = document.getElementById('distance');
const blockCountLabel = document.getElementById('blockCount');
const roomIdLabel = document.getElementById('roomId');
const worldSeedLabel = document.getElementById('worldSeed');
const healthBarInner = document.getElementById('healthBarInner');
const healthText = document.getElementById('healthText');
const ammoDisplay = document.getElementById('ammoDisplay');
const damageIndicator = document.getElementById('damageIndicator');
const safeZoneStatusEl = document.getElementById('safeZoneStatus');

// Terrain system
let chunkWorld;
let dustParticles = null;

// Projectile geometry
let projectileGeometry, projectileMaterial;

// Socket.io initialization
function initSocket() {
    socket = io();
    
    socket.on('connect', () => {
        console.log('Connected to server');
        isConnected = true;
        updateConnectionStatus();
    });
    
    socket.on('disconnect', () => {
        console.log('Disconnected from server');
        isConnected = false;
        updateConnectionStatus();
    });
    
    socket.on('game-joined', (data) => {
        console.log('Joined game:', data);
        roomId = data.roomId;
        playerId = data.playerId;
        
        roomIdLabel.textContent = roomId;
        worldSeedLabel.textContent = data.gameState.worldSeed;
        
        // Initialize world with server seed
        if (chunkWorld) {
            chunkWorld.seed = data.gameState.worldSeed;
            chunkWorld.noiseGenerator.seed = data.gameState.worldSeed;
        }
        
        // Update player list
        updatePlayerList(data.gameState.players);
        
        // Load existing blocks
        data.gameState.blocks.forEach(block => {
            addMultiplayerBlock(block);
        });
        
        // Load bots
        data.gameState.bots.forEach(bot => {
            addMultiplayerBot(bot);
        });
        
        joinModal.classList.add('hidden');
        playerList.classList.remove('hidden');
        chatContainer.classList.remove('hidden');
        gameStarted = true;
        
        canvas.requestPointerLock();
    });
    
    socket.on('join-failed', (data) => {
        alert('Failed to join game: ' + data.reason);
    });
    
    socket.on('player-joined', (data) => {
        console.log('Player joined:', data.player.name);
        addOtherPlayer(data.player);
        addChatMessage('System', `${data.player.name} joined the game`, '#4ade80');
    });
    
    socket.on('player-left', (data) => {
        console.log('Player left:', data.playerId);
        removeOtherPlayer(data.playerId);
        addChatMessage('System', 'A player left the game', '#ef4444');
    });
    
    socket.on('player-updated', (data) => {
        updateOtherPlayer(data.playerId, data.data);
    });
    
    socket.on('block-placed', (data) => {
        addMultiplayerBlock({
            id: data.blockId,
            playerId: data.playerId,
            position: data.blockData.position,
            rotation: data.blockData.rotation,
            variation: data.blockData.variation
        });
    });
    
    socket.on('block-removed', (data) => {
        removeMultiplayerBlock(data.blockId);
    });
    
    socket.on('projectile-fired', (data) => {
        createMultiplayerProjectile(data);
    });
    
    socket.on('projectiles-updated', (data) => {
        updateMultiplayerProjectiles(data.projectiles);
    });
    
    socket.on('bots-updated', (data) => {
        updateMultiplayerBots(data.bots);
    });
    
    socket.on('bot-hit', (data) => {
        handleBotHit(data);
    });
    
    socket.on('player-hit', (data) => {
        handlePlayerHit(data);
    });
    
    socket.on('player-respawned', (data) => {
        handlePlayerRespawn(data);
    });
    
    socket.on('chat-message', (data) => {
        const playerColor = getPlayerColor(data.playerId);
        addChatMessage(data.playerName, data.message, playerColor);
    });
}

// Multiplayer functions
function updateConnectionStatus() {
    if (isConnected) {
        connectionStatus.textContent = 'Connected';
        connectionStatus.className = 'connected';
    } else {
        connectionStatus.textContent = 'Disconnected';
        connectionStatus.className = 'disconnected';
    }
}

function getPlayerColor(playerId) {
    const colors = ['#3498db', '#e74c3c', '#2ecc71', '#f39c12'];
    return colors[Math.abs(playerId.split('').reduce((a, b) => a + b.charCodeAt(0), 0)) % colors.length];
}

function addOtherPlayer(playerData) {
    console.log('Adding other player:', playerData);
    
    // Create player mesh
    const geometry = new THREE.CapsuleGeometry(0.3, 1.9, 4, 8);
    const material = new THREE.MeshLambertMaterial({ color: playerData.color });
    const mesh = new THREE.Mesh(geometry, material);
    
    // Create name label
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    canvas.width = 256;
    canvas.height = 64;
    context.fillStyle = '#ffffff';
    context.font = '24px Arial';
    context.textAlign = 'center';
    context.fillText(playerData.name, 128, 40);
    
    const texture = new THREE.CanvasTexture(canvas);
    const labelMaterial = new THREE.SpriteMaterial({ map: texture });
    const label = new THREE.Sprite(labelMaterial);
    label.scale.set(2, 0.5, 1);
    label.position.y = 1.5;
    
    mesh.add(label);
    scene.add(mesh);
    
    otherPlayers.set(playerData.id, {
        mesh: mesh,
        label: label,
        data: playerData
    });
    
    updatePlayerList();
}

function removeOtherPlayer(playerId) {
    const playerObj = otherPlayers.get(playerId);
    if (playerObj) {
        scene.remove(playerObj.mesh);
        otherPlayers.delete(playerId);
        updatePlayerList();
    }
}

function updateOtherPlayer(playerId, data) {
    const playerObj = otherPlayers.get(playerId);
    if (playerObj) {
        // Update position
        if (data.position) {
            playerObj.mesh.position.set(data.position.x, data.position.y, data.position.z);
        }
        
        // Update rotation
        if (data.rotation) {
            playerObj.mesh.rotation.y = data.rotation.yaw;
        }
        
        // Update data
        Object.assign(playerObj.data, data);
    }
}

function updatePlayerList() {
    const players = Array.from(otherPlayers.values()).map(p => p.data);
    players.push({ id: playerId, name: playerName, health: player.health });
    
    playersContainer.innerHTML = '';
    players.forEach(p => {
        const div = document.createElement('div');
        div.style.color = getPlayerColor(p.id);
        div.innerHTML = `${p.name} (${p.health || 100}HP)`;
        playersContainer.appendChild(div);
    });
}

function addMultiplayerBlock(blockData) {
    const block = createOrganicBlock(blockData.variation);
    block.position.set(blockData.position.x, blockData.position.y, blockData.position.z);
    block.rotation.set(blockData.rotation.x, blockData.rotation.y, blockData.rotation.z);
    block.userData.isMultiplayerBlock = true;
    block.userData.blockId = blockData.id;
    block.userData.playerId = blockData.playerId;
    
    scene.add(block);
    multiplayerBlocks.set(blockData.id, block);
}

function removeMultiplayerBlock(blockId) {
    const block = multiplayerBlocks.get(blockId);
    if (block) {
        scene.remove(block);
        multiplayerBlocks.delete(blockId);
    }
}

function createMultiplayerProjectile(data) {
    const projectileMesh = new THREE.Mesh(projectileGeometry, projectileMaterial);
    projectileMesh.position.set(
        data.projectileData.position.x,
        data.projectileData.position.y,
        data.projectileData.position.z
    );
    
    scene.add(projectileMesh);
    
    multiplayerProjectiles.set(data.projectileId, {
        mesh: projectileMesh,
        data: data.projectileData,
        playerId: data.playerId
    });
}

function updateMultiplayerProjectiles(projectilesData) {
    // Remove old projectiles
    for (const [id, projectile] of multiplayerProjectiles.entries()) {
        const exists = projectilesData.find(p => p.id === id);
        if (!exists) {
            scene.remove(projectile.mesh);
            multiplayerProjectiles.delete(id);
        }
    }
    
    // Update existing projectiles
    projectilesData.forEach(projectileData => {
        const projectile = multiplayerProjectiles.get(projectileData.id);
        if (projectile) {
            projectile.mesh.position.set(
                projectileData.position.x,
                projectileData.position.y,
                projectileData.position.z
            );
        }
    });
}

function addMultiplayerBot(botData) {
    // Create bot head (sphere) with metallic material
    const headGeometry = new THREE.SphereGeometry(0.3, 16, 16);
    const headMaterial = new THREE.MeshStandardMaterial({ 
        color: 0x660000,
        metalness: 1.0,
        roughness: 0.05,
        emissive: 0xff0000,
        emissiveIntensity: 0.8
    });
    const headMesh = new THREE.Mesh(headGeometry, headMaterial);
    
    const botGroup = new THREE.Group();
    botGroup.add(headMesh);
    botGroup.position.set(botData.position.x, botData.position.y, botData.position.z);
    
    scene.add(botGroup);
    multiplayerBots.set(botData.id, {
        group: botGroup,
        headMesh: headMesh,
        data: botData
    });
}

function updateMultiplayerBots(botsData) {
    botsData.forEach(botData => {
        const bot = multiplayerBots.get(botData.id);
        if (bot) {
            bot.group.position.set(botData.position.x, botData.position.y, botData.position.z);
            bot.group.rotation.y = botData.rotation.yaw;
            bot.data = botData;
            
            // Update visibility based on active status
            bot.group.visible = botData.isActive;
        } else {
            addMultiplayerBot(botData);
        }
    });
}

function handleBotHit(data) {
    const bot = multiplayerBots.get(data.botId);
    if (bot) {
        // Flash effect
        bot.headMesh.material.emissive.setHex(0xffffff);
        setTimeout(() => {
            bot.headMesh.material.emissive.setHex(0xff0000);
        }, 200);
        
        if (data.eliminated) {
            bot.group.visible = false;
            addChatMessage('System', `Bot eliminated by ${getPlayerName(data.shooterId)}!`, '#ff6b6b');
        }
    }
}

function handlePlayerHit(data) {
    if (data.targetPlayerId === playerId) {
        // We were hit
        player.health = data.newHealth;
        updateHealth();
        showDamageIndicator();
        
        if (data.newHealth <= 0) {
            addChatMessage('System', `You were eliminated by ${getPlayerName(data.shooterId)}!`, '#ff6b6b');
        }
    } else {
        // Someone else was hit
        const targetPlayer = otherPlayers.get(data.targetPlayerId);
        if (targetPlayer) {
            targetPlayer.data.health = data.newHealth;
            updatePlayerList();
        }
    }
}

function handlePlayerRespawn(data) {
    if (data.playerId === playerId) {
        player.health = data.newHealth;
        player.position.set(data.position.x, data.position.y, data.position.z);
        updateHealth();
        addChatMessage('System', 'You respawned!', '#4ade80');
    } else {
        const targetPlayer = otherPlayers.get(data.playerId);
        if (targetPlayer) {
            targetPlayer.data.health = data.newHealth;
            targetPlayer.mesh.position.set(data.position.x, data.position.y, data.position.z);
            updatePlayerList();
        }
    }
}

function getPlayerName(playerId) {
    if (playerId === this.playerId) return playerName;
    const player = otherPlayers.get(playerId);
    return player ? player.data.name : 'Unknown';
}

function addChatMessage(sender, message, color = '#ffffff') {
    const messageEl = document.createElement('div');
    messageEl.className = 'chat-message';
    messageEl.innerHTML = `<span class="chat-player" style="color: ${color}">${sender}:</span> ${message}`;
    chatMessages.appendChild(messageEl);
    chatMessages.scrollTop = chatMessages.scrollHeight;
    
    // Limit messages
    while (chatMessages.children.length > 50) {
        chatMessages.removeChild(chatMessages.firstChild);
    }
}

function sendChatMessage(message) {
    if (message.trim() && socket && isConnected) {
        socket.emit('chat-message', { message: message.trim() });
        chatInput.value = '';
    }
}

// Send player updates to server
function sendPlayerUpdate() {
    if (!socket || !isConnected || !gameStarted) return;
    
    socket.emit('player-update', {
        position: {
            x: player.position.x,
            y: player.position.y,
            z: player.position.z
        },
        rotation: {
            yaw: yaw,
            pitch: pitch
        },
        health: player.health,
        ammo: currentAmmo,
        isReloading: isReloading,
        mode: mode,
        buildDistance: buildDistance,
        blockCount: blockCount
    });
}

// Terrain system (simplified for multiplayer)
class TerrainNoiseGenerator {
    constructor(seed) {
        this.seed = seed;
        this.heightCache = new Map();
    }

    noise2D(x, z, frequency) {
        const seedOffset = this.seed * 0.0001;
        return Math.sin((x + seedOffset) * frequency) * Math.cos((z + seedOffset * 1.3) * frequency);
    }

    getTerrainHeight(worldX, worldZ) {
        const key = `${worldX},${worldZ}`;
        if (this.heightCache.has(key)) {
            return this.heightCache.get(key);
        }

        const continentNoise = this.noise2D(worldX, worldZ, TERRAIN_CONFIG.CONTINENT_FREQUENCY);
        const hillNoise = this.noise2D(worldX, worldZ, TERRAIN_CONFIG.HILL_FREQUENCY);
        const detailNoise = this.noise2D(worldX, worldZ, TERRAIN_CONFIG.DETAIL_FREQUENCY);
        
        const totalNoise = continentNoise * 0.6 + hillNoise * 0.3 + detailNoise * 0.1;
        let height = TERRAIN_CONFIG.BASE_HEIGHT + totalNoise * TERRAIN_CONFIG.HEIGHT_VARIATION;
        height = Math.max(TERRAIN_CONFIG.MIN_HEIGHT, Math.min(TERRAIN_CONFIG.MAX_HEIGHT, height));
        
        if (this.heightCache.size < 10000) {
            this.heightCache.set(key, height);
        }
        
        return height;
    }
}

class ChunkedTerrainWorld {
    constructor(seed = 12345) {
        this.seed = seed;
        this.chunks = new Map();
        this.noiseGenerator = new TerrainNoiseGenerator(seed);
        this.loadedChunks = 0;
    }

    getTerrainHeight(worldX, worldZ) {
        return this.noiseGenerator.getTerrainHeight(worldX, worldZ);
    }

    update(playerPosition) {
        // Simplified for multiplayer - just track height
    }
}

// Create organic block geometry
function createOrganicBlock(variation = 0.5) {
    const geometry = new THREE.BufferGeometry();
    const baseGeometry = new THREE.IcosahedronGeometry(0.4 + variation * 0.2, 2);
    
    const positions = baseGeometry.attributes.position.array;
    const newPositions = [];
    
    for (let i = 0; i < positions.length; i += 3) {
        let x = positions[i];
        let y = positions[i + 1];
        let z = positions[i + 2];
        
        const length = Math.sqrt(x*x + y*y + z*z);
        x /= length;
        y /= length;
        z /= length;
        
        const scale = 0.4 + variation * 0.15;
        const truncation = 0.3 + variation * 0.2;
        
        const organicFactor = 1 + (Math.sin(x * 3) + Math.sin(y * 3) + Math.sin(z * 3)) * 0.05 * variation;
        
        x *= scale * (1 - truncation * (Math.abs(y) + Math.abs(z)) / 2) * organicFactor;
        y *= scale * (1 - truncation * (Math.abs(x) + Math.abs(z)) / 2) * organicFactor;
        z *= scale * (1 - truncation * (Math.abs(x) + Math.abs(y)) / 2) * organicFactor;
        
        newPositions.push(x, y, z);
    }
    
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(newPositions, 3));
    geometry.setIndex(baseGeometry.index);
    geometry.computeVertexNormals();
    
    const hue = 0.58 + (Math.random() - 0.5) * 0.1;
    const saturation = 0.6 + Math.random() * 0.3;
    const lightness = 0.5 + Math.random() * 0.3;
    
    const material = new THREE.MeshPhongMaterial({
        color: new THREE.Color().setHSL(hue, saturation, lightness),
        shininess: 60 + Math.random() * 80,
        transparent: true,
        opacity: 0.85 + Math.random() * 0.15
    });
    
    const block = new THREE.Mesh(geometry, material);
    block.castShadow = true;
    block.receiveShadow = true;
    block.userData.isBlock = true;
    
    return block;
}

// Create preview mesh
function createPreviewMesh() {
    const geometry = new THREE.IcosahedronGeometry(0.4, 2);
    previewMaterial = new THREE.MeshBasicMaterial({
        color: 0x00aaff,
        wireframe: true,
        transparent: true,
        opacity: 0.6,
        depthTest: false,
        depthWrite: false
    });
    
    previewMesh = new THREE.Mesh(geometry, previewMaterial);
    previewMesh.visible = false;
    scene.add(previewMesh);
}

// Update preview mesh
function updatePreviewMesh() {
    if (!gameStarted || !previewMesh || mode !== 'BUILD') return;
    
    const direction = new THREE.Vector3(0, 0, -1);
    direction.applyQuaternion(camera.quaternion);
    
    const targetPosition = new THREE.Vector3()
        .copy(player.position)
        .add(direction.multiplyScalar(buildDistance));
    
    const terrainHeight = chunkWorld.getTerrainHeight(Math.floor(targetPosition.x), Math.floor(targetPosition.z));
    if (targetPosition.y < terrainHeight + 0.5) {
        targetPosition.y = terrainHeight + 0.5;
    }
    
    const snapSize = 0.3;
    targetPosition.x = Math.round(targetPosition.x / snapSize) * snapSize;
    targetPosition.z = Math.round(targetPosition.z / snapSize) * snapSize;
    targetPosition.y = Math.round(targetPosition.y / snapSize) * snapSize;
    
    previewMesh.position.copy(targetPosition);
    
    const time = Date.now() * 0.001;
    previewMaterial.opacity = 0.5 + Math.sin(time * 3) * 0.15;
    previewMesh.visible = true;
}

// Building system
function placeBlock() {
    if (mode !== 'BUILD' || !gameStarted || !previewMesh || !socket || !isConnected) return;
    
    const targetPosition = previewMesh.position.clone();
    
    if (lastPlacedPosition && isBuilding) {
        const minDistance = 0.15;
        const distance = lastPlacedPosition.distanceTo(targetPosition);
        if (distance < minDistance) return;
    }
    
    if (blockCount >= MAX_BLOCKS) return;
    
    // Send to server
    socket.emit('place-block', {
        position: {
            x: targetPosition.x,
            y: targetPosition.y,
            z: targetPosition.z
        },
        rotation: {
            x: previewMesh.rotation.x,
            y: previewMesh.rotation.y,
            z: previewMesh.rotation.z
        },
        variation: Math.random()
    });
    
    // Create local block immediately for responsiveness
    const block = createOrganicBlock();
    block.position.copy(targetPosition);
    block.rotation.copy(previewMesh.rotation);
    block.userData.isLocalBlock = true;
    
    scene.add(block);
    placedBlocks.push(block);
    blockCount++;
    blockCountLabel.textContent = `${blockCount}/${MAX_BLOCKS}`;
    
    lastPlacedPosition = targetPosition.clone();
}

function removeBlock() {
    if (mode !== 'BUILD' || !socket || !isConnected) return;
    
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const target = player.position.clone().add(dir.multiplyScalar(buildDistance));
    
    let closestBlock = null;
    let closestDistance = Infinity;
    let closestBlockId = null;
    
    // Check multiplayer blocks
    for (const [blockId, block] of multiplayerBlocks.entries()) {
        const distance = block.position.distanceTo(target);
        if (distance < 1.0 && distance < closestDistance) {
            closestDistance = distance;
            closestBlock = block;
            closestBlockId = blockId;
        }
    }
    
    if (closestBlockId) {
        socket.emit('remove-block', { blockId: closestBlockId });
    }
}

// Shooting system
function createToyGun() {
    gunGroup = new THREE.Group();
    const white = new THREE.MeshToonMaterial({color: 0xffffff});
    const blue = new THREE.MeshToonMaterial({color: 0x3498db});
    const purple = new THREE.MeshToonMaterial({color: 0x9b59b6});
    
    const main = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.28, 0.24), white);
    main.position.set(0.5, 0, 0);
    gunGroup.add(main);
    
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.2, 8), purple);
    barrel.rotation.z = Math.PI / 2;
    barrel.position.set(1.05, 0, 0);
    gunGroup.add(barrel);
    
    const flashGeometry = new THREE.ConeGeometry(0.08, 0.25, 8);
    const flashMaterial = new THREE.MeshBasicMaterial({
        color: 0xffaa00,
        transparent: true,
        opacity: 0,
        emissive: 0xffaa00
    });
    muzzleFlash = new THREE.Mesh(flashGeometry, flashMaterial);
    muzzleFlash.position.set(1.2, 0, 0);
    muzzleFlash.rotation.z = Math.PI / 2;
    gunGroup.add(muzzleFlash);
    
    camera.add(gunGroup);
    scene.add(camera);
    gunGroup.position.set(0.8, -0.5, -1.2);
    gunGroup.rotation.y = -0.1 - Math.PI / 2 + Math.PI;
}

function initProjectileSystem() {
    projectileGeometry = new THREE.SphereGeometry(0.05, 8, 8);
    projectileMaterial = new THREE.MeshBasicMaterial({
        color: 0xffff00,
        emissive: 0x444400
    });
}

function shoot() {
    if (mode !== 'SHOOT' || !socket || !isConnected) return;
    if (isReloading || currentAmmo <= 0) return;
    
    const now = Date.now();
    const timeBetweenShots = 60000 / GUN_CONFIG.FIRE_RATE;
    if (now - lastShotTime < timeBetweenShots) return;
    
    lastShotTime = now;
    currentAmmo--;
    updateAmmoUI();
    
    muzzleFlashTime = GUN_CONFIG.MUZZLE_FLASH_DURATION;
    
    // Create local projectile
    const startPosition = new THREE.Vector3();
    camera.getWorldPosition(startPosition);
    
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    startPosition.addScaledVector(forward, 0.5);
    
    const velocity = forward.clone();
    velocity.multiplyScalar(GUN_CONFIG.PROJECTILE_SPEED);
    
    // Send to server
    socket.emit('fire-projectile', {
        position: {
            x: startPosition.x,
            y: startPosition.y,
            z: startPosition.z
        },
        velocity: {
            x: velocity.x,
            y: velocity.y,
            z: velocity.z
        }
    });
    
    // Check for hits locally
    checkProjectileHits(startPosition, forward);
    
    if (currentAmmo === 0) {
        setTimeout(() => startReload(), 500);
    }
}

function checkProjectileHits(position, direction) {
    const raycaster = new THREE.Raycaster(position, direction);
    
    // Check bot hits
    for (const [botId, bot] of multiplayerBots.entries()) {
        if (!bot.data.isActive) continue;
        
        const distance = position.distanceTo(bot.group.position);
        if (distance < 50) { // Max hit distance
            const intersects = raycaster.intersectObject(bot.headMesh);
            if (intersects.length > 0) {
                socket.emit('hit-bot', { botId: botId, damage: 1 });
                break;
            }
        }
    }
    
    // Check player hits
    for (const [playerId, playerObj] of otherPlayers.entries()) {
        const distance = position.distanceTo(playerObj.mesh.position);
        if (distance < 50) {
            const intersects = raycaster.intersectObject(playerObj.mesh);
            if (intersects.length > 0) {
                socket.emit('hit-player', { targetPlayerId: playerId, damage: 20 });
                break;
            }
        }
    }
}

function startReload() {
    if (isReloading || currentAmmo >= maxAmmo) return;
    
    isReloading = true;
    recoilIndex = 0;
    updateAmmoUI();
    
    setTimeout(() => {
        currentAmmo = maxAmmo;
        isReloading = false;
        updateAmmoUI();
    }, GUN_CONFIG.RELOAD_TIME * 1000);
}

function updateAmmoUI() {
    ammoDisplay.textContent = isReloading ? 'RELOADING...' : `${currentAmmo}/${maxAmmo}`;
}

function updateMuzzleFlash(deltaTime) {
    if (!muzzleFlash) return;
    
    if (muzzleFlashTime > 0) {
        muzzleFlashTime -= deltaTime;
        const intensity = muzzleFlashTime / GUN_CONFIG.MUZZLE_FLASH_DURATION;
        muzzleFlash.material.opacity = intensity;
        muzzleFlash.scale.setScalar(1 + Math.random() * 0.5);
    } else {
        muzzleFlash.material.opacity = 0;
    }
}

// Player movement and physics
function updatePlayer(delta) {
    if (!gameStarted) return;
    
    // Movement logic (simplified)
    const moveSpeed = 0.05;
    const moveVec = new THREE.Vector3();
    
    if (keys['KeyW']) moveVec.z -= 1;
    if (keys['KeyS']) moveVec.z += 1;
    if (keys['KeyA']) moveVec.x -= 1;
    if (keys['KeyD']) moveVec.x += 1;
    
    if (moveVec.length() > 0) {
        moveVec.normalize();
        moveVec.multiplyScalar(moveSpeed);
        const rotationMatrix = new THREE.Matrix4().makeRotationY(yaw);
        moveVec.applyMatrix4(rotationMatrix);
        
        player.position.add(moveVec);
    }
    
    // Simple gravity
    player.velocity.y -= 0.001;
    player.position.y += player.velocity.y;
    
    // Ground check
    const terrainHeight = chunkWorld.getTerrainHeight(Math.floor(player.position.x), Math.floor(player.position.z));
    if (player.position.y <= terrainHeight + player.height / 2) {
        player.position.y = terrainHeight + player.height / 2;
        player.velocity.y = 0;
        player.isOnGround = true;
    } else {
        player.isOnGround = false;
    }
    
    // Jump
    if (keys['Space'] && player.isOnGround) {
        player.velocity.y = 0.05;
        player.isOnGround = false;
    }
    
    camera.position.copy(player.position);
    camera.rotation.x = pitch;
    camera.rotation.y = yaw;
    
    updatePreviewMesh();
    
    if (isBuilding) placeBlock();
    if (isRemoving) removeBlock();
}

function updateHealth() {
    const pct = (player.health / player.maxHealth) * 100;
    healthBarInner.style.width = pct + '%';
    healthText.textContent = Math.round(pct) + '%';
}

function showDamageIndicator() {
    damageIndicator.style.opacity = '1';
    setTimeout(() => damageIndicator.style.opacity = '0', 300);
}

// Lighting setup
function createLighting() {
    const ambient = new THREE.AmbientLight(0x1a1a2a, 0.2);
    scene.add(ambient);

    const moonLight = new THREE.DirectionalLight(0x2a2a4a, 1.8);
    moonLight.position.set(-50, 120, 80);
    moonLight.castShadow = true;
    moonLight.shadow.mapSize.width = 2048;
    moonLight.shadow.mapSize.height = 2048;
    scene.add(moonLight);

    const fireGlow = new THREE.PointLight(0x0f0f1a, 2.5, 200, 2);
    fireGlow.position.set(0, 20, -50);
    scene.add(fireGlow);

    scene.fog = new THREE.FogExp2(0x0f0f1a, 0.035);
}

// Initialize the game
function init() {
    canvas = document.getElementById('canvas');
    renderer = new THREE.WebGLRenderer({canvas: canvas, antialias: true});
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    
    scene = new THREE.Scene();
    
    // Create procedural sky
    const skyGeometry = new THREE.SphereGeometry(2500, 32, 32);
    const skyMaterial = new THREE.ShaderMaterial({
        uniforms: {
            topColor: { value: new THREE.Color(0x000000) },
            bottomColor: { value: new THREE.Color(0x482539) },
            offset: { value: -0.3 },
            exponent: { value: 5.5 },
        },
        vertexShader: `
            varying vec3 vWorldPosition;
            void main() {
                vec4 worldPosition = modelMatrix * vec4(position, 1.0);
                vWorldPosition = worldPosition.xyz;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `,
        fragmentShader: `
            uniform vec3 topColor;
            uniform vec3 bottomColor;
            uniform float offset;
            uniform float exponent;
            varying vec3 vWorldPosition;
            void main() {
                vec3 normalizedPos = normalize(vWorldPosition);
                float gradientFactor = (normalizedPos.y + 1.7) * 0.5;
                gradientFactor = smoothstep(0.0, 1.0, gradientFactor);
                gradientFactor = pow(gradientFactor, exponent);
                gl_FragColor = vec4(mix(bottomColor, topColor, gradientFactor), 1.0);
            }
        `,
        side: THREE.BackSide
    });
    
    const sky = new THREE.Mesh(skyGeometry, skyMaterial);
    scene.add(sky);

    camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 3000);
    camera.position.copy(player.position);
    camera.rotation.order = 'YXZ';

    // Initialize terrain system
    chunkWorld = new ChunkedTerrainWorld(12345);

    createLighting();
    createPreviewMesh();
    initProjectileSystem();
    createToyGun();

    setupControls();
    updateUI();
    animate();
}

function updateUI() {
    modeLabel.textContent = mode;
    distanceLabel.textContent = buildDistance;
    blockCountLabel.textContent = `${blockCount}/${MAX_BLOCKS}`;
    updateAmmoUI();
    updateHealth();
}

// Controls
function setupControls() {
    // Join game button
    joinButton.addEventListener('click', () => {
        const name = playerNameInput.value.trim();
        if (name) {
            playerName = name;
            if (socket && isConnected) {
                socket.emit('join-game', { name: name });
            }
        }
    });
    
    // Enter key in name input
    playerNameInput.addEventListener('keydown', (e) => {
        if (e.code === 'Enter') {
            joinButton.click();
        }
    });
    
    // Chat input
    chatInput.addEventListener('keydown', (e) => {
        if (e.code === 'Enter') {
            sendChatMessage(chatInput.value);
        }
    });

    document.addEventListener('click', () => {
        if (!isPointerLocked && gameStarted) {
            canvas.requestPointerLock();
        }
    });

    document.addEventListener('pointerlockchange', () => {
        isPointerLocked = document.pointerLockElement === canvas;
    });

    document.addEventListener('mousemove', (e) => {
        if (isPointerLocked) {
            yaw -= e.movementX * 0.002;
            pitch -= e.movementY * 0.002;
            pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, pitch));
        }
    });

    document.addEventListener('mousedown', (e) => {
        if (!isPointerLocked || !gameStarted) return;
        
        if (e.button === 0) {
            keys['MouseLeft'] = true;
            if (mode === 'BUILD') {
                isBuilding = true;
                placeBlock();
                if (previewMesh) previewMesh.visible = false;
            } else {
                shoot();
            }
        } else if (e.button === 2) {
            if (mode === 'BUILD') {
                isRemoving = true;
                removeBlock();
            }
        }
    });

    document.addEventListener('mouseup', (e) => {
        if (e.button === 0) {
            keys['MouseLeft'] = false;
            isBuilding = false;
            lastPlacedPosition = null;
            if (previewMesh && mode === 'BUILD') previewMesh.visible = true;
        }
        if (e.button === 2) {
            isRemoving = false;
        }
    });

    document.addEventListener('keydown', (e) => {
        keys[e.code] = true;
        
        if (e.code === 'Tab') {
            e.preventDefault();
            mode = (mode === 'BUILD') ? 'SHOOT' : 'BUILD';
            updateUI();
            if (previewMesh) {
                previewMesh.visible = (mode === 'BUILD');
            }
        }
        if (e.code === 'KeyR') startReload();
        if (e.code === 'KeyM') {
            mode = (mode === 'BUILD') ? 'SHOOT' : 'BUILD';
            updateUI();
            if (previewMesh) {
                previewMesh.visible = (mode === 'BUILD');
            }
        }
    });

    document.addEventListener('keyup', (e) => {
        keys[e.code] = false;
    });

    document.addEventListener('wheel', (e) => {
        if (mode === 'BUILD') {
            buildDistance = Math.max(2, Math.min(20, buildDistance + (e.deltaY > 0 ? 1 : -1)));
            distanceLabel.textContent = buildDistance;
        }
    }, {passive: false});

    document.addEventListener('contextmenu', (e) => {
        if (isPointerLocked) e.preventDefault();
    });
}

// Animation loop
function animate() {
    requestAnimationFrame(animate);
    const delta = clock.getDelta();
    
    updatePlayer(delta);
    updateMuzzleFlash(delta);
    
    // Send player updates periodically
    if (gameStarted && socket && isConnected) {
        sendPlayerUpdate();
    }
    
    // Update gun recoil
    gunRecoilOffset.multiplyScalar(0.88);
    if (gunGroup) {
        gunGroup.position.set(
            0.8 + gunRecoilOffset.x,
            -0.5 + gunRecoilOffset.y,
            -1.2 + gunRecoilOffset.z
        );
    }
    
    renderer.render(scene, camera);
}

// Window resize handler
window.addEventListener('resize', () => {
    if (camera) {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
    }
});

// Initialize when ready
function startWhenReady() {
    if (typeof THREE !== 'undefined' && typeof io !== 'undefined') {
        initSocket();
        init();
    } else {
        setTimeout(startWhenReady, 100);
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startWhenReady);
} else {
    startWhenReady();
}