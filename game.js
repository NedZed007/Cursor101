(() => {
  "use strict";

  const CONFIG = {
    gravity: 1760,
    jumpVelocity: -710,
    baseSpeed: 270,
    maxSpeed: 540,
    speedRamp: 0.018,
    playerWidth: 48,
    playerHeight: 68,
    heroWidth: 54,
    heroHeight: 72,
    highScoreKey: "rooftop-runaway-high-score",
  };

  const COLORS = {
    roof: "#211044",
    ink: "#20103f",
    window: "#ffe88a",
    windowDim: "#ffc857",
    moon: "#fff3b0",
    boost: "#ff9f1c",
    shield: "#46d7ff",
  };

  const buildingColors = ["#f45b69", "#3fc1c9", "#f9c74f", "#90be6d", "#9b5de5", "#f8961e", "#43aa8b"];

  const starSeeds = Array.from({ length: 78 }, (_, index) => ({
    x: (index * 97) % 1280,
    y: 24 + ((index * 53) % 250),
    r: 1 + ((index * 7) % 18) / 12,
    twinkle: (index % 5) * 0.4,
  }));

  const cloudSeeds = [
    { x: 70, y: 92, size: 1.05, speed: 0.12 },
    { x: 420, y: 132, size: 0.72, speed: 0.18 },
    { x: 850, y: 76, size: 0.9, speed: 0.1 },
    { x: 1120, y: 174, size: 0.62, speed: 0.2 },
  ];

  // Shared math and drawing helpers.
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const random = (min, max) => min + Math.random() * (max - min);

  function rectsOverlap(a, b) {
    return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
  }

  function roundedRect(ctx, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + width - r, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + r);
    ctx.lineTo(x + width, y + height - r);
    ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    ctx.lineTo(x + r, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  // Web Audio keeps the game self-contained while still providing responsive sound effects.
  class AudioManager {
    constructor() {
      this.ctx = null;
      this.enabled = true;
    }

    unlock() {
      if (!this.enabled) return;
      try {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) {
          this.enabled = false;
          return;
        }
        if (!this.ctx) this.ctx = new AudioContext();
        if (this.ctx.state === "suspended") this.ctx.resume();
      } catch (error) {
        this.enabled = false;
      }
    }

    tone({ type = "sine", frequency = 440, endFrequency = null, duration = 0.14, gain = 0.16, delay = 0 }) {
      if (!this.enabled || !this.ctx) return;
      const now = this.ctx.currentTime + delay;
      const oscillator = this.ctx.createOscillator();
      const volume = this.ctx.createGain();

      oscillator.type = type;
      oscillator.frequency.setValueAtTime(frequency, now);
      if (endFrequency) oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, endFrequency), now + duration);

      volume.gain.setValueAtTime(0.0001, now);
      volume.gain.exponentialRampToValueAtTime(gain, now + 0.015);
      volume.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      oscillator.connect(volume);
      volume.connect(this.ctx.destination);
      oscillator.start(now);
      oscillator.stop(now + duration + 0.02);
    }

    play(name) {
      this.unlock();
      if (name === "jump") {
        this.tone({ type: "triangle", frequency: 330, endFrequency: 740, duration: 0.15, gain: 0.14 });
      } else if (name === "land") {
        this.tone({ type: "sine", frequency: 150, endFrequency: 70, duration: 0.12, gain: 0.18 });
        this.tone({ type: "square", frequency: 260, endFrequency: 180, duration: 0.08, gain: 0.05, delay: 0.02 });
      } else if (name === "life") {
        this.tone({ type: "sawtooth", frequency: 330, endFrequency: 90, duration: 0.42, gain: 0.18 });
      } else if (name === "boost") {
        this.tone({ type: "square", frequency: 440, endFrequency: 980, duration: 0.25, gain: 0.13 });
        this.tone({ type: "triangle", frequency: 660, endFrequency: 1320, duration: 0.22, gain: 0.08, delay: 0.08 });
      } else if (name === "shield") {
        this.tone({ type: "sine", frequency: 520, endFrequency: 780, duration: 0.2, gain: 0.12 });
        this.tone({ type: "sine", frequency: 780, endFrequency: 520, duration: 0.2, gain: 0.08, delay: 0.12 });
      } else if (name === "gameover") {
        this.tone({ type: "triangle", frequency: 392, endFrequency: 196, duration: 0.28, gain: 0.16 });
        this.tone({ type: "triangle", frequency: 330, endFrequency: 130, duration: 0.34, gain: 0.15, delay: 0.22 });
        this.tone({ type: "sine", frequency: 220, endFrequency: 73, duration: 0.45, gain: 0.18, delay: 0.48 });
      }
    }
  }

  // Scrolling world objects: rooftops, collectibles, and landing particles.
  class Building {
    constructor(x, width, height, color, index) {
      this.x = x;
      this.width = width;
      this.height = height;
      this.color = color;
      this.index = index;
      this.antenna = Math.random() > 0.72;
      this.roofTrim = Math.random() > 0.35 ? "#fff8dc" : "#20103f";
      this.windowOffset = Math.floor(Math.random() * 5);
    }

    getTop(gameHeight) {
      return gameHeight - this.height;
    }

    containsX(x) {
      return x >= this.x + 8 && x <= this.x + this.width - 8;
    }

    update(scroll) {
      this.x -= scroll;
    }

    draw(ctx, gameHeight) {
      const top = this.getTop(gameHeight);
      const wobble = Math.sin(this.index * 1.7) * 9;

      ctx.save();
      ctx.fillStyle = "rgba(0, 0, 0, 0.14)";
      roundedRect(ctx, this.x + 8, top + 12, this.width, this.height, 22);
      ctx.fill();

      ctx.fillStyle = this.color;
      roundedRect(ctx, this.x + wobble * 0.15, top, this.width, this.height + 30, 24);
      ctx.fill();

      ctx.fillStyle = "rgba(255, 255, 255, 0.18)";
      roundedRect(ctx, this.x + 14, top + 16, this.width * 0.22, this.height - 16, 18);
      ctx.fill();

      ctx.fillStyle = COLORS.roof;
      roundedRect(ctx, this.x - 8, top - 12, this.width + 16, 22, 12);
      ctx.fill();
      ctx.fillStyle = this.roofTrim;
      roundedRect(ctx, this.x + 12, top - 19, this.width - 24, 10, 8);
      ctx.fill();

      const cols = Math.max(2, Math.floor(this.width / 38));
      const rows = Math.max(2, Math.floor((this.height - 38) / 36));
      const gapX = this.width / (cols + 1);

      for (let row = 0; row < rows; row += 1) {
        for (let col = 0; col < cols; col += 1) {
          const lit = (row + col + this.windowOffset) % 3 !== 0;
          const wx = this.x + gapX * (col + 1) - 8;
          const wy = top + 30 + row * 34;
          ctx.fillStyle = lit ? COLORS.window : "rgba(32, 16, 63, 0.34)";
          roundedRect(ctx, wx, wy, 16, 18, 4);
          ctx.fill();
          if (lit) {
            ctx.fillStyle = COLORS.windowDim;
            ctx.fillRect(wx + 2, wy + 3, 4, 12);
          }
        }
      }

      if (this.antenna) {
        ctx.strokeStyle = COLORS.ink;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(this.x + this.width * 0.72, top - 17);
        ctx.lineTo(this.x + this.width * 0.72, top - 58);
        ctx.stroke();
        ctx.fillStyle = COLORS.window;
        ctx.beginPath();
        ctx.arc(this.x + this.width * 0.72, top - 62, 6, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  class PowerUp {
    constructor(type, x, y) {
      this.type = type;
      this.x = x;
      this.y = y;
      this.width = 38;
      this.height = 38;
      this.collected = false;
      this.spin = Math.random() * Math.PI * 2;
    }

    update(dt, scroll) {
      this.x -= scroll;
      this.spin += dt * 5.4;
    }

    getBounds() {
      return { x: this.x - this.width / 2, y: this.y - this.height / 2, width: this.width, height: this.height };
    }

    draw(ctx) {
      if (this.collected) return;
      ctx.save();
      ctx.translate(this.x, this.y + Math.sin(this.spin * 1.4) * 5);
      ctx.rotate(Math.sin(this.spin) * 0.16);

      const color = this.type === "boost" ? COLORS.boost : COLORS.shield;
      ctx.shadowColor = color;
      ctx.shadowBlur = 18;
      ctx.fillStyle = color;
      ctx.strokeStyle = "#fff8dc";
      ctx.lineWidth = 4;

      if (this.type === "boost") {
        ctx.beginPath();
        ctx.moveTo(0, -24);
        ctx.lineTo(18, -2);
        ctx.lineTo(7, 1);
        ctx.lineTo(17, 24);
        ctx.lineTo(-17, -4);
        ctx.lineTo(-4, -6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(0, -24);
        ctx.quadraticCurveTo(23, -16, 21, 4);
        ctx.quadraticCurveTo(17, 20, 0, 28);
        ctx.quadraticCurveTo(-17, 20, -21, 4);
        ctx.quadraticCurveTo(-23, -16, 0, -24);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#fff8dc";
        ctx.fillRect(-4, -10, 8, 22);
        ctx.fillRect(-12, -2, 24, 8);
      }

      ctx.restore();
    }
  }

  class Particle {
    constructor(x, y, color) {
      this.x = x;
      this.y = y;
      this.vx = random(-160, 130);
      this.vy = random(-260, -80);
      this.life = random(0.35, 0.7);
      this.maxLife = this.life;
      this.size = random(4, 10);
      this.color = color;
    }

    update(dt, scroll) {
      this.x += this.vx * dt - scroll;
      this.y += this.vy * dt;
      this.vy += 900 * dt;
      this.life -= dt;
    }

    draw(ctx) {
      const alpha = clamp(this.life / this.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = this.color;
      ctx.beginPath();
      ctx.arc(this.x, this.y, this.size * alpha, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Animated characters handle their own movement state and cartoon drawing.
  class Player {
    constructor(game) {
      this.game = game;
      this.width = CONFIG.playerWidth;
      this.height = CONFIG.playerHeight;
      this.x = 0;
      this.y = 0;
      this.vy = 0;
      this.onGround = false;
      this.currentBuilding = null;
      this.runPhase = 0;
      this.wasAirborne = false;
    }

    resetOnBuilding(building) {
      this.x = this.game.width * 0.25;
      this.currentBuilding = building;
      this.onGround = true;
      this.vy = 0;
      this.wasAirborne = false;
      this.y = building.getTop(this.game.height) - this.height;
    }

    jump() {
      if (!this.onGround || this.game.state !== "running") return;
      this.vy = CONFIG.jumpVelocity;
      this.onGround = false;
      this.currentBuilding = null;
      this.wasAirborne = true;
      this.game.audio.play("jump");
    }

    getBounds() {
      return { x: this.x + 7, y: this.y + 3, width: this.width - 14, height: this.height - 6 };
    }

    update(dt) {
      this.x = this.game.width * 0.25 + (this.game.boostTimer > 0 ? 16 : 0);
      this.runPhase += (this.onGround ? 15 : 5) * dt;

      if (this.onGround) {
        const footCenter = this.x + this.width * 0.52;
        if (!this.currentBuilding || !this.currentBuilding.containsX(footCenter)) {
          this.onGround = false;
          this.currentBuilding = null;
          this.wasAirborne = true;
        } else {
          this.y = this.currentBuilding.getTop(this.game.height) - this.height;
        }
        return;
      }

      const previousBottom = this.y + this.height;
      this.vy += CONFIG.gravity * dt;
      this.y += this.vy * dt;

      if (this.vy < 0) return;

      const footCenter = this.x + this.width * 0.52;
      for (const building of this.game.buildings) {
        const top = building.getTop(this.game.height);
        if (building.containsX(footCenter) && previousBottom <= top + 14 && this.y + this.height >= top) {
          this.land(building);
          break;
        }
      }
    }

    land(building) {
      this.onGround = true;
      this.currentBuilding = building;
      this.y = building.getTop(this.game.height) - this.height;
      this.vy = 0;
      this.game.audio.play("land");
      this.game.spawnLandingParticles(this.x + this.width / 2, this.y + this.height, building.color);

      const landingRatio = (this.x + this.width / 2 - building.x) / building.width;
      if (this.wasAirborne && landingRatio > 0.08 && landingRatio < 0.42) {
        this.game.rewardGreatJump();
      }
      this.wasAirborne = false;
    }

    draw(ctx) {
      const x = this.x;
      const y = this.y;
      const legSwing = Math.sin(this.runPhase) * (this.onGround ? 7 : 2);
      const bob = this.onGround ? Math.abs(Math.sin(this.runPhase)) * 2 : 0;

      ctx.save();
      ctx.translate(x, y + bob);

      if (this.game.shieldActive) {
        ctx.strokeStyle = "rgba(77, 216, 255, 0.72)";
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.ellipse(this.width / 2, this.height / 2, 38, 48, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (this.game.boostTimer > 0) {
        ctx.fillStyle = "rgba(255, 159, 28, 0.82)";
        ctx.beginPath();
        ctx.moveTo(-14, 42);
        ctx.lineTo(-34 - Math.sin(this.runPhase) * 8, 32);
        ctx.lineTo(-12, 52);
        ctx.closePath();
        ctx.fill();
      }

      ctx.fillStyle = "#d6a34a";
      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(47, 31, 17, 22, -0.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = COLORS.ink;
      ctx.font = "900 14px Arial";
      ctx.fillText("$", 42, 36);

      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(20, 42);
      ctx.lineTo(14 + legSwing, 65);
      ctx.moveTo(31, 43);
      ctx.lineTo(38 - legSwing, 65);
      ctx.stroke();
      ctx.fillStyle = COLORS.ink;
      ctx.fillRect(8 + legSwing, 62, 17, 6);
      ctx.fillRect(31 - legSwing, 62, 17, 6);

      ctx.fillStyle = "#fff8dc";
      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = 4;
      roundedRect(ctx, 8, 24, 33, 30, 11);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#e63946";
      ctx.fillRect(10, 31, 29, 7);
      ctx.fillRect(10, 44, 29, 7);

      ctx.fillStyle = "#f7b267";
      ctx.beginPath();
      ctx.arc(25, 13, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = COLORS.ink;
      roundedRect(ctx, 10, 7, 30, 10, 5);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(20, 12, 2.5, 0, Math.PI * 2);
      ctx.arc(31, 12, 2.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(12, 32);
      ctx.lineTo(-4, 44 + Math.sin(this.runPhase) * 4);
      ctx.moveTo(39, 33);
      ctx.lineTo(53, 25 + Math.cos(this.runPhase) * 4);
      ctx.stroke();

      ctx.restore();
    }
  }

  class Hero {
    constructor(game) {
      this.game = game;
      this.width = CONFIG.heroWidth;
      this.height = CONFIG.heroHeight;
      this.x = 0;
      this.y = 0;
      this.phase = 0;
    }

    update(dt) {
      this.phase += dt * 8;
      this.x = this.game.player.x - this.game.heroGap;
      const center = this.x + this.width / 2;
      const roof = this.game.findBuildingUnderX(center);
      if (roof) {
        this.y = roof.getTop(this.game.height) - this.height + Math.sin(this.phase) * 2;
      } else {
        this.y = this.game.height - 220 + Math.sin(this.phase * 1.4) * 10;
      }
    }

    draw(ctx) {
      const x = this.x;
      const y = this.y;
      const capeWave = Math.sin(this.phase) * 8;

      ctx.save();
      ctx.translate(x, y);

      ctx.fillStyle = "#e63946";
      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(12, 25);
      ctx.quadraticCurveTo(-28, 36 + capeWave, -18, 70);
      ctx.quadraticCurveTo(5, 58, 28, 55);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#27a8ff";
      roundedRect(ctx, 14, 22, 32, 36, 12);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ffd166";
      ctx.beginPath();
      ctx.moveTo(30, 31);
      ctx.lineTo(38, 42);
      ctx.lineTo(30, 52);
      ctx.lineTo(22, 42);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(19, 55);
      ctx.lineTo(12 + capeWave * 0.15, 72);
      ctx.moveTo(41, 55);
      ctx.lineTo(50 - capeWave * 0.15, 72);
      ctx.stroke();

      ctx.fillStyle = "#f7b267";
      ctx.beginPath();
      ctx.arc(30, 12, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ffd166";
      ctx.beginPath();
      ctx.moveTo(15, 4);
      ctx.lineTo(28, -13);
      ctx.lineTo(32, 3);
      ctx.lineTo(45, -9);
      ctx.lineTo(43, 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#fff";
      roundedRect(ctx, 16, 8, 28, 9, 5);
      ctx.fill();
      ctx.fillStyle = COLORS.ink;
      ctx.fillRect(22, 11, 5, 3);
      ctx.fillRect(34, 11, 5, 3);

      ctx.restore();
    }
  }

  // Main game controller: input, procedural generation, scoring, lives, and rendering.
  class Game {
    constructor() {
      this.canvas = document.getElementById("gameCanvas");
      this.ctx = this.canvas.getContext("2d");
      this.width = 1280;
      this.height = 720;
      this.state = "idle";
      this.lastTime = 0;
      this.distance = 0;
      this.score = 0;
      this.lives = 3;
      this.heroGap = 230;
      this.boostTimer = 0;
      this.shieldActive = false;
      this.warningCooldown = 0;
      this.messageTimeout = null;
      this.countdownTimer = null;
      this.buildings = [];
      this.powerUps = [];
      this.particles = [];
      this.buildingIndex = 0;
      this.audio = new AudioManager();
      this.player = new Player(this);
      this.hero = new Hero(this);
      this.highScore = this.loadHighScore();

      this.dom = {
        lives: document.getElementById("livesDisplay"),
        score: document.getElementById("scoreDisplay"),
        highScore: document.getElementById("highScoreDisplay"),
        finalScore: document.getElementById("finalScore"),
        finalHighScore: document.getElementById("finalHighScore"),
        startOverlay: document.getElementById("startOverlay"),
        countdownOverlay: document.getElementById("countdownOverlay"),
        pauseOverlay: document.getElementById("pauseOverlay"),
        gameOverOverlay: document.getElementById("gameOverOverlay"),
        message: document.getElementById("messageBanner"),
        shieldBadge: document.getElementById("shieldBadge"),
        boostBadge: document.getElementById("boostBadge"),
        startButton: document.getElementById("startButton"),
        resumeButton: document.getElementById("resumeButton"),
        playAgainButton: document.getElementById("playAgainButton"),
        jumpButton: document.getElementById("jumpButton"),
      };

      this.bindEvents();
      this.resize();
      this.resetWorld(true);
      this.updateHud();
      requestAnimationFrame((time) => this.loop(time));
    }

    bindEvents() {
      window.addEventListener("resize", () => this.resize());
      document.addEventListener("keydown", (event) => {
        if (event.code === "Space" || event.code === "ArrowUp") {
          event.preventDefault();
          this.handleJump();
        } else if (event.key.toLowerCase() === "p") {
          this.togglePause();
        }
      });

      const jump = (event) => {
        event.preventDefault();
        this.handleJump();
      };

      this.dom.startButton.addEventListener("click", () => this.startNewGame());
      this.dom.resumeButton.addEventListener("click", () => this.togglePause());
      this.dom.playAgainButton.addEventListener("click", () => this.startNewGame());
      this.dom.jumpButton.addEventListener("pointerdown", jump);
      this.canvas.addEventListener("pointerdown", jump);
    }

    resize() {
      const rect = this.canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      this.width = Math.max(320, rect.width);
      this.height = Math.max(220, rect.height);
      this.canvas.width = Math.floor(this.width * dpr);
      this.canvas.height = Math.floor(this.height * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (this.player.currentBuilding) {
        this.player.x = this.width * 0.25;
        this.player.y = this.player.currentBuilding.getTop(this.height) - this.player.height;
      }
    }

    loadHighScore() {
      try {
        return Number.parseInt(localStorage.getItem(CONFIG.highScoreKey) || "0", 10) || 0;
      } catch (error) {
        return 0;
      }
    }

    saveHighScore() {
      try {
        localStorage.setItem(CONFIG.highScoreKey, String(this.highScore));
      } catch (error) {
        // The game still works if local storage is disabled.
      }
    }

    startNewGame() {
      this.audio.unlock();
      this.distance = 0;
      this.score = 0;
      this.lives = 3;
      this.heroGap = 235;
      this.boostTimer = 0;
      this.shieldActive = false;
      this.warningCooldown = 0;
      this.resetWorld(true);
      this.updateHud();
      this.hideAllOverlays();
      this.startCountdown();
    }

    resetWorld(fullReset = false) {
      this.buildings = [];
      this.powerUps = [];
      this.particles = [];
      this.buildingIndex = 0;

      const firstHeight = clamp(this.height * 0.36, 115, 260);
      const first = new Building(-80, Math.max(360, this.width * 0.46), firstHeight, buildingColors[0], this.buildingIndex);
      this.buildingIndex += 1;
      this.buildings.push(first);

      while (this.lastBuilding().x + this.lastBuilding().width < this.width + 650) {
        this.addBuilding();
      }

      this.player.resetOnBuilding(first);
      this.heroGap = fullReset ? 235 : 225;
      this.hero.update(0);
    }

    hideAllOverlays() {
      this.dom.startOverlay.classList.add("hidden");
      this.dom.pauseOverlay.classList.add("hidden");
      this.dom.gameOverOverlay.classList.add("hidden");
      this.dom.countdownOverlay.classList.add("hidden");
    }

    startCountdown() {
      window.clearInterval(this.countdownTimer);
      this.state = "countdown";
      const steps = ["3", "2", "1", "GO!"];
      let index = 0;
      this.dom.countdownOverlay.textContent = steps[index];
      this.dom.countdownOverlay.classList.remove("hidden");

      this.countdownTimer = window.setInterval(() => {
        index += 1;
        if (index >= steps.length) {
          window.clearInterval(this.countdownTimer);
          this.dom.countdownOverlay.classList.add("hidden");
          this.state = "running";
          this.lastTime = performance.now();
          return;
        }
        this.dom.countdownOverlay.textContent = steps[index];
      }, 760);
    }

    loop(time) {
      const rawDt = this.lastTime ? (time - this.lastTime) / 1000 : 0;
      const dt = clamp(rawDt, 0, 0.05);
      this.lastTime = time;

      if (this.state === "running") {
        this.update(dt);
      }

      this.draw();
      requestAnimationFrame((nextTime) => this.loop(nextTime));
    }

    getDifficulty() {
      return clamp(this.distance / 9000, 0, 1);
    }

    getCurrentSpeed() {
      const ramped = Math.min(CONFIG.maxSpeed, CONFIG.baseSpeed + this.distance * CONFIG.speedRamp);
      return this.boostTimer > 0 ? ramped * 1.18 : ramped;
    }

    update(dt) {
      const speed = this.getCurrentSpeed();
      const scroll = speed * dt;
      this.distance += scroll;
      this.score = Math.floor(this.distance / 5);

      if (this.boostTimer > 0) this.boostTimer = Math.max(0, this.boostTimer - dt);
      if (this.warningCooldown > 0) this.warningCooldown -= dt;

      for (const building of this.buildings) building.update(scroll);
      for (const powerUp of this.powerUps) powerUp.update(dt, scroll);
      for (const particle of this.particles) particle.update(dt, scroll);

      this.buildings = this.buildings.filter((building) => building.x + building.width > -180);
      this.powerUps = this.powerUps.filter((powerUp) => !powerUp.collected && powerUp.x > -100);
      this.particles = this.particles.filter((particle) => particle.life > 0);

      while (this.lastBuilding().x + this.lastBuilding().width < this.width + 650) {
        this.addBuilding();
      }

      this.player.update(dt);
      this.updateChase(dt);
      this.hero.update(dt);
      this.checkPowerUps();
      this.updateHud();

      if (this.player.y > this.height + 120) {
        this.handleMistake("fall");
      } else if (this.hero.x + this.hero.width * 0.86 >= this.player.x + 4) {
        this.handleMistake("caught");
      }
    }

    updateChase(dt) {
      const difficulty = this.getDifficulty();
      const airbornePenalty = this.player.onGround ? 0 : 4.8;
      this.heroGap -= (5.2 + difficulty * 7.8 + airbornePenalty) * dt;

      if (this.boostTimer > 0) {
        this.heroGap += 44 * dt;
      }

      this.heroGap = clamp(this.heroGap, 42, 285);

      if (this.heroGap < 92 && this.warningCooldown <= 0) {
        this.showMessage("The Hero Is Catching Up!");
        this.warningCooldown = 4;
      }
    }

    addBuilding() {
      const last = this.lastBuilding();
      const difficulty = this.getDifficulty();
      const minGap = 78 + difficulty * 24;
      const maxGap = 138 + difficulty * 76;
      const gap = random(minGap, maxGap);
      const minWidth = 155 - difficulty * 28;
      const maxWidth = 315 - difficulty * 62;
      const width = random(Math.max(116, minWidth), Math.max(145, maxWidth));
      const minHeight = clamp(this.height * 0.24, 90, 190);
      const maxHeight = clamp(this.height * 0.54, 185, 370);
      const height = clamp(random(last.height - 92, last.height + 102), minHeight, maxHeight);
      const color = buildingColors[this.buildingIndex % buildingColors.length];
      const building = new Building(last.x + last.width + gap, width, height, color, this.buildingIndex);

      this.buildingIndex += 1;
      this.buildings.push(building);

      const spawnChance = 0.14 + difficulty * 0.07;
      if (this.buildingIndex > 4 && Math.random() < spawnChance) {
        const type = Math.random() > 0.58 ? "shield" : "boost";
        const powerX = building.x + building.width * random(0.35, 0.72);
        const powerY = building.getTop(this.height) - random(45, 72);
        this.powerUps.push(new PowerUp(type, powerX, powerY));
      }
    }

    lastBuilding() {
      return this.buildings[this.buildings.length - 1];
    }

    findBuildingUnderX(x) {
      return this.buildings.find((building) => building.containsX(x)) || null;
    }

    checkPowerUps() {
      const playerBounds = this.player.getBounds();
      for (const powerUp of this.powerUps) {
        if (!powerUp.collected && rectsOverlap(playerBounds, powerUp.getBounds())) {
          powerUp.collected = true;
          if (powerUp.type === "boost") {
            this.boostTimer = 5.2;
            this.heroGap = clamp(this.heroGap + 34, 0, 285);
            this.audio.play("boost");
            this.showMessage("Speed Boost Activated!");
          } else {
            this.shieldActive = true;
            this.audio.play("shield");
            this.showMessage("Shield Activated!");
          }
        }
      }
    }

    rewardGreatJump() {
      this.heroGap = clamp(this.heroGap + 20, 0, 285);
      this.score += 12;
      this.showMessage("Great Jump!");
    }

    handleMistake(reason) {
      if (this.state !== "running") return;

      if (this.shieldActive) {
        this.shieldActive = false;
        this.heroGap = 235;
        this.boostTimer = Math.max(this.boostTimer, 1.2);
        this.rescuePlayer();
        this.audio.play("shield");
        this.showMessage("Shield Saved You!");
        this.updateHud();
        return;
      }

      this.lives -= 1;
      this.audio.play("life");
      this.updateHud();

      if (this.lives <= 0) {
        this.endGame();
        return;
      }

      this.showMessage(reason === "caught" ? "The Hero Caught Up!" : "Watch The Gaps!");
      this.state = "countdown";
      window.setTimeout(() => {
        if (this.state === "gameover") return;
        this.resetWorld(false);
        this.updateHud();
        this.startCountdown();
      }, 720);
    }

    rescuePlayer() {
      let safeBuilding = this.findBuildingUnderX(this.width * 0.25);
      if (!safeBuilding) {
        safeBuilding = this.buildings.find((building) => building.x + building.width > this.width * 0.22) || this.buildings[0];
      }
      this.player.resetOnBuilding(safeBuilding);
      this.hero.update(0);
    }

    endGame() {
      this.state = "gameover";
      this.audio.play("gameover");
      this.highScore = Math.max(this.highScore, this.score);
      this.saveHighScore();
      this.dom.finalScore.textContent = this.score.toLocaleString();
      this.dom.finalHighScore.textContent = this.highScore.toLocaleString();
      this.dom.gameOverOverlay.classList.remove("hidden");
      this.dom.countdownOverlay.classList.add("hidden");
      this.updateHud();
    }

    togglePause() {
      if (this.state === "running") {
        this.state = "paused";
        this.dom.pauseOverlay.classList.remove("hidden");
      } else if (this.state === "paused") {
        this.state = "running";
        this.dom.pauseOverlay.classList.add("hidden");
        this.lastTime = performance.now();
      }
    }

    handleJump() {
      this.audio.unlock();
      if (this.state === "running") {
        this.player.jump();
      }
    }

    updateHud() {
      const hearts = Array.from({ length: 3 }, (_, index) => (index < this.lives ? "♥" : "♡")).join(" ");
      this.dom.lives.textContent = hearts;
      this.dom.lives.setAttribute("aria-label", `${this.lives} lives remaining`);
      this.dom.score.textContent = this.score.toLocaleString();
      this.dom.highScore.textContent = Math.max(this.highScore, this.score).toLocaleString();
      this.dom.shieldBadge.classList.toggle("hidden", !this.shieldActive);
      this.dom.boostBadge.classList.toggle("hidden", this.boostTimer <= 0);
      if (this.boostTimer > 0) {
        this.dom.boostBadge.textContent = `Boost ${Math.ceil(this.boostTimer)}s`;
      }
    }

    showMessage(text) {
      window.clearTimeout(this.messageTimeout);
      this.dom.message.textContent = text;
      this.dom.message.classList.remove("hidden");
      this.messageTimeout = window.setTimeout(() => {
        this.dom.message.classList.add("hidden");
      }, 1450);
    }

    spawnLandingParticles(x, y, color) {
      for (let i = 0; i < 18; i += 1) {
        this.particles.push(new Particle(x + random(-18, 18), y - 2, i % 3 === 0 ? "#fff8dc" : color));
      }
    }

    draw() {
      this.ctx.clearRect(0, 0, this.width, this.height);
      this.drawBackground();

      for (const building of this.buildings) building.draw(this.ctx, this.height);
      for (const powerUp of this.powerUps) powerUp.draw(this.ctx);
      this.hero.draw(this.ctx);
      this.player.draw(this.ctx);
      for (const particle of this.particles) particle.draw(this.ctx);

      this.drawChaseMeter();
    }

    drawBackground() {
      const ctx = this.ctx;
      const sky = ctx.createLinearGradient(0, 0, 0, this.height);
      sky.addColorStop(0, "#11134d");
      sky.addColorStop(0.48, "#42308b");
      sky.addColorStop(1, "#ff8a65");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, this.width, this.height);

      ctx.fillStyle = COLORS.moon;
      ctx.beginPath();
      ctx.arc(this.width * 0.82, this.height * 0.17, Math.max(22, this.width * 0.035), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(17, 19, 77, 0.55)";
      ctx.beginPath();
      ctx.arc(this.width * 0.84, this.height * 0.145, Math.max(20, this.width * 0.031), 0, Math.PI * 2);
      ctx.fill();

      this.drawStars(ctx);
      this.drawClouds(ctx);
      this.drawCityLayer(ctx, 0.18, 0.42, "#28246f", "#ffe27a");
      this.drawCityLayer(ctx, 0.34, 0.3, "#32217c", "#ffcf5a");
    }

    drawStars(ctx) {
      const time = performance.now() / 1000;
      for (const star of starSeeds) {
        const x = (star.x / 1280) * this.width;
        const y = (star.y / 720) * this.height;
        const alpha = 0.45 + Math.sin(time * 2 + star.twinkle) * 0.25;
        ctx.fillStyle = `rgba(255, 248, 220, ${alpha})`;
        ctx.beginPath();
        ctx.arc(x, y, star.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    drawClouds(ctx) {
      for (const cloud of cloudSeeds) {
        const travel = (this.distance * cloud.speed) % (this.width + 240);
        const x = ((cloud.x / 1280) * this.width - travel + this.width + 120) % (this.width + 240) - 120;
        const y = (cloud.y / 720) * this.height + Math.sin(performance.now() / 1400 + cloud.size) * 4;
        const size = cloud.size * Math.max(0.72, this.width / 1150);
        ctx.save();
        ctx.globalAlpha = 0.8;
        ctx.fillStyle = "rgba(255, 248, 220, 0.78)";
        ctx.beginPath();
        ctx.arc(x, y, 28 * size, 0, Math.PI * 2);
        ctx.arc(x + 28 * size, y - 12 * size, 36 * size, 0, Math.PI * 2);
        ctx.arc(x + 66 * size, y, 26 * size, 0, Math.PI * 2);
        ctx.arc(x + 34 * size, y + 12 * size, 34 * size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    drawCityLayer(ctx, parallax, heightRatio, color, lightColor) {
      const baseY = this.height * (1 - heightRatio);
      const widthUnit = 70;
      const offset = (this.distance * parallax) % widthUnit;

      ctx.save();
      ctx.fillStyle = color;
      for (let x = -widthUnit - offset; x < this.width + widthUnit; x += widthUnit) {
        const index = Math.floor((x + offset) / widthUnit);
        const buildingHeight = 70 + ((index * 37) % 110);
        const buildingWidth = 44 + ((index * 19) % 42);
        ctx.fillRect(x, baseY - buildingHeight, buildingWidth, buildingHeight + this.height * heightRatio);

        ctx.fillStyle = lightColor;
        for (let wy = baseY - buildingHeight + 16; wy < baseY - 10; wy += 22) {
          for (let wx = x + 10; wx < x + buildingWidth - 8; wx += 20) {
            if ((Math.floor(wx + wy) + index) % 3 !== 0) ctx.fillRect(wx, wy, 7, 9);
          }
        }
        ctx.fillStyle = color;
      }
      ctx.restore();
    }

    drawChaseMeter() {
      const ctx = this.ctx;
      const meterWidth = clamp(this.width * 0.22, 120, 250);
      const x = this.width - meterWidth - 18;
      const y = 18;
      const fillRatio = clamp((this.heroGap - 42) / (285 - 42), 0, 1);

      ctx.save();
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = "rgba(255, 248, 220, 0.88)";
      roundedRect(ctx, x, y, meterWidth, 22, 11);
      ctx.fill();
      ctx.fillStyle = fillRatio < 0.28 ? "#ff3478" : "#64df8a";
      roundedRect(ctx, x + 4, y + 4, (meterWidth - 8) * fillRatio, 14, 8);
      ctx.fill();
      ctx.fillStyle = COLORS.ink;
      ctx.font = "900 10px Arial";
      ctx.textAlign = "center";
      ctx.fillText("HERO GAP", x + meterWidth / 2, y + 42);
      ctx.restore();
    }
  }

  window.addEventListener("DOMContentLoaded", () => {
    new Game();
  });
})();
