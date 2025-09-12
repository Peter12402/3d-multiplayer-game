// Game configuration
const SERVER_URL = 'https://peter-3d-game-server-a961cb8f95d0.herokuapp.com'; // Replace with your Heroku app URL
const MOVEMENT_SPEED = 5;
const JUMP_FORCE = 8;
const GRAVITY = -20;

// Game variables
let scene, camera, renderer, socket;
let players = {};
let localPlayer;
let keys = {};
let velocity = { x: 0, y: 0, z: 0 };
let isGrounded = false;
let mouseX = 0, mouseY = 0;

// Initialize the game
function init() {
    initThreeJS();
    initSocket();
    initControls();
    createWorld();
    createLocalPlayer();
    animate();
}

// Initialize Three.js
function initThreeJS() {
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x87CEEB);
    
    camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.set(0, 5, 10);
    
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    document.getElementById('gameContainer').appendChild(renderer.domElement);
    
    // Add lighting
    const ambientLight = new THREE.AmbientLight(0x404040, 0.4);
    scene.add(ambientLight);
    
    const directionalLight = new THREE.DirectionalLight(0xffffff, 1);
    directionalLight.position.set(10, 10, 5);
    directionalLight.castShadow = true;
    directionalLight.shadow.mapSize.width = 2048;
    directionalLight.shadow.mapSize.height = 2048;
    scene.add(directionalLight);
}

// Initialize Socket.IO connection
function initSocket() {
    try {
        socket = io(SERVER_URL);
        
        socket.on('connect', () => {
            console.log('Connected to server');
            updateConnectionStatus('connected', 'Connected');
        });
        
        socket.on('disconnect', () => {
            console.log('Disconnected from server');
            updateConnectionStatus('disconnected', 'Disconnected');
        });
        
        socket.on('connect_error', (error) => {
            console.error('Connection error:', error);
            updateConnectionStatus('disconnected', 'Connection Error');
        });
        
        socket.on('playerJoined', (playerData) => {
            console.log('Player joined:', playerData.id);
            createRemotePlayer(playerData);
            updatePlayerList();
        });
        
        socket.on('playerLeft', (playerId) => {
            console.log('Player left:', playerId);
            removePlayer(playerId);
            updatePlayerList();
        });
        
        socket.on('playerMoved', (playerData) => {
            if (players[playerData.id]) {
                updatePlayerPosition(playerData);
            }
        });
        
        socket.on('playersUpdate', (playersData) => {
            updatePlayerCount(Object.keys(playersData).length);
            
            // Update existing players or create new ones
            Object.keys(playersData).forEach(playerId => {
                if (playerId !== socket.id) {
                    if (!players[playerId]) {
                        createRemotePlayer(playersData[playerId]);
                    } else {
                        updatePlayerPosition(playersData[playerId]);
                    }
                }
            });
            
            // Remove players that are no longer connected
            Object.keys(players).forEach(playerId => {
                if (!playersData[playerId] && playerId !== socket.id) {
                    removePlayer(playerId);
                }
            });
        });
        
        updateConnectionStatus('connecting', 'Connecting...');
    } catch (error) {
        console.error('Failed to initialize socket:', error);
        updateConnectionStatus('disconnected', 'Failed to Connect');
    }
}

// Initialize controls
function initControls() {
    document.addEventListener('keydown', (event) => {
        keys[event.key.toLowerCase()] = true;
        if (event.key === ' ') {
            event.preventDefault();
        }
    });
    
    document.addEventListener('keyup', (event) => {
        keys[event.key.toLowerCase()] = false;
    });
    
    document.addEventListener('mousemove', (event) => {
        if (document.pointerLockElement === renderer.domElement) {
            mouseX += event.movementX * 0.002;
            mouseY += event.movementY * 0.002;
            mouseY = Math.max(-Math.PI/2, Math.min(Math.PI/2, mouseY));
        }
    });
    
    renderer.domElement.addEventListener('click', () => {
        renderer.domElement.requestPointerLock();
    });
    
    window.addEventListener('resize', onWindowResize);
}

// Create the game world
function createWorld() {
    // Ground
    const groundGeometry = new THREE.PlaneGeometry(50, 50);
    const groundMaterial = new THREE.MeshLambertMaterial({ color: 0x00aa00 });
    const ground = new THREE.Mesh(groundGeometry, groundMaterial);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    
    // Some obstacles
    for (let i = 0; i < 10; i++) {
        const boxGeometry = new THREE.BoxGeometry(
            Math.random() * 2 + 1,
            Math.random() * 3 + 1,
            Math.random() * 2 + 1
        );
        const boxMaterial = new THREE.MeshLambertMaterial({ 
            color: new THREE.Color().setHSL(Math.random(), 0.7, 0.5) 
        });
        const box = new THREE.Mesh(boxGeometry, boxMaterial);
        box.position.set(
            (Math.random() - 0.5) * 40,
            box.geometry.parameters.height / 2,
            (Math.random() - 0.5) * 40
        );
        box.castShadow = true;
        box.receiveShadow = true;
        scene.add(box);
    }
}

// Create local player
function createLocalPlayer() {
    const geometry = new THREE.CapsuleGeometry(0.5, 1.5, 8, 16);
    const material = new THREE.MeshLambertMaterial({ color: 0x0066ff });
    localPlayer = new THREE.Mesh(geometry, material);
    localPlayer.position.set(0, 1, 0);
    localPlayer.castShadow = true;
    scene.add(localPlayer);
    
    if (socket && socket.id) {
        players[socket.id] = localPlayer;
    }
}

// Create remote player
function createRemotePlayer(playerData) {
    const geometry = new THREE.CapsuleGeometry(0.5, 1.5, 8, 16);
    const material = new THREE.MeshLambertMaterial({ color: 0xff6600 });
    const player = new THREE.Mesh(geometry, material);
    player.position.set(playerData.x, playerData.y, playerData.z);
    player.castShadow = true;
    scene.add(player);
    players[playerData.id] = player;
}

// Update player position
function updatePlayerPosition(playerData) {
    if (players[playerData.id]) {
        players[playerData.id].position.set(playerData.x, playerData.y, playerData.z);
        players[playerData.id].rotation.y = playerData.rotation;
    }
}

// Remove player
function removePlayer(playerId) {
    if (players[playerId]) {
        scene.remove(players[playerId]);
        delete players[playerId];
    }
}

// Handle player movement
function handleMovement(deltaTime) {
    if (!localPlayer) return;
    
    const direction = new THREE.Vector3();
    
    // Handle horizontal movement
    if (keys['w']) direction.z -= 1;
    if (keys['s']) direction.z += 1;
    if (keys['a']) direction.x -= 1;
    if (keys['d']) direction.x += 1;
    
    if (direction.length() > 0) {
        direction.normalize();
        direction.applyQuaternion(camera.quaternion);
        direction.y = 0;
        direction.normalize();
        
        velocity.x = direction.x * MOVEMENT_SPEED;
        velocity.z = direction.z * MOVEMENT_SPEED;
    } else {
        velocity.x = 0;
        velocity.z = 0;
    }
    
    // Handle jumping
    if (keys[' '] && isGrounded) {
        velocity.y = JUMP_FORCE;
        isGrounded = false;
    }
    
    // Apply gravity
    velocity.y += GRAVITY * deltaTime;
    
    // Update position
    localPlayer.position.x += velocity.x * deltaTime;
    localPlayer.position.y += velocity.y * deltaTime;
    localPlayer.position.z += velocity.z * deltaTime;
    
    // Ground collision
    if (localPlayer.position.y <= 1) {
        localPlayer.position.y = 1;
        velocity.y = 0;
        isGrounded = true;
    }
    
    // Keep player in bounds
    localPlayer.position.x = Math.max(-25, Math.min(25, localPlayer.position.x));
    localPlayer.position.z = Math.max(-25, Math.min(25, localPlayer.position.z));
    
    // Update camera position and rotation
    camera.position.copy(localPlayer.position);
    camera.position.y += 2;
    camera.rotation.set(mouseY, mouseX, 0);
    
    // Send position to server
    if (socket && socket.connected) {
        socket.emit('playerMove', {
            x: localPlayer.position.x,
            y: localPlayer.position.y,
            z: localPlayer.position.z,
            rotation: mouseX
        });
    }
}

// Update connection status UI
function updateConnectionStatus(status, text) {
    const statusElement = document.getElementById('connectionStatus');
    statusElement.className = status;
    statusElement.textContent = text;
}

// Update player count
function updatePlayerCount(count) {
    document.getElementById('playerCount').textContent = count;
}

// Update player list
function updatePlayerList() {
    const playerListElement = document.getElementById('playerList');
    const connectedPlayers = Object.keys(players).filter(id => id !== (socket ? socket.id : null));
    playerListElement.innerHTML = connectedPlayers.length > 0 
        ? 'Other players: ' + connectedPlayers.length
        : 'No other players';
}

// Handle window resize
function onWindowResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
}

// Animation loop
function animate() {
    requestAnimationFrame(animate);
    
    const deltaTime = 1/60; // Approximate 60 FPS
    handleMovement(deltaTime);
    
    renderer.render(scene, camera);
}

// Start the game when page loads
window.addEventListener('load', init);