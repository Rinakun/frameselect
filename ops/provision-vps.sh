#!/usr/bin/env bash
# Run from a provider console or keep the current SSH session open until tested.
set -Eeuo pipefail
umask 022

DEPLOY_USER="${DEPLOY_USER:-deploy}"
SSH_PORT="${SSH_PORT:-22}"
HARDEN_SSH=false
usage() {
  echo "Penggunaan: sudo bash ops/provision-vps.sh [--deploy-user NAME] [--ssh-port PORT] [--harden-ssh]"
  echo "SSH_PORT harus sudah aktif di sshd; script ini tidak mengubah port."
}
die() { echo "GALAT: $*" >&2; exit 1; }
warn() { echo "PERINGATAN: $*" >&2; }
trap 'echo "GALAT: provisioning berhenti pada baris $LINENO. Perbaiki penyebabnya lalu ulangi; biarkan sesi SSH terbuka." >&2' ERR
while (($#)); do
  case "$1" in
    --deploy-user) [[ $# -ge 2 ]] || die "Nama user belum diisi"; DEPLOY_USER="$2"; shift 2 ;;
    --ssh-port) [[ $# -ge 2 ]] || die "Port SSH belum diisi"; SSH_PORT="$2"; shift 2 ;;
    --harden-ssh) HARDEN_SSH=true; shift ;;
    --help|-h) usage; exit 0 ;;
    *) usage; die "Argumen tidak dikenal: $1" ;;
  esac
done
[[ $EUID -eq 0 ]] || die "Jalankan sebagai root."
[[ "$DEPLOY_USER" =~ ^[a-z_][a-z0-9_-]{0,31}$ && "$DEPLOY_USER" != root ]] || die "Nama user deploy tidak valid."
[[ "$SSH_PORT" =~ ^[0-9]{1,5}$ ]] || die "Port SSH tidak valid."
SSH_PORT=$((10#$SSH_PORT))
((SSH_PORT >= 1 && SSH_PORT <= 65535)) || die "Port SSH tidak valid."
# shellcheck source=/dev/null
. /etc/os-release
[[ "$ID" == ubuntu && "$VERSION_ID" == 24.04 ]] || die "Hanya Ubuntu 24.04 LTS yang didukung."
case "$(dpkg --print-architecture)" in
  amd64) AWS_ARCH=x86_64 ;;
  arm64) AWS_ARCH=aarch64 ;;
  *) die "Installer AWS CLI ini hanya mendukung amd64/arm64." ;;
esac
command -v sshd >/dev/null || die "Pasang dan konfigurasi openssh-server terlebih dahulu."
sshd -t
# No `grep -q` after a pipe: under `set -o pipefail` an early grep exit SIGPIPEs the writer and fails the check.
sshd -T | grep -x "port $SSH_PORT" >/dev/null || die "SSH_PORT belum dikonfigurasi di sshd; konfigurasi dan uji terlebih dahulu."
ss -H -ltn | awk '{print $4}' | grep -E ":${SSH_PORT}$" >/dev/null || die "SSH_PORT belum aktif."
if [[ -n "${SSH_CONNECTION:-}" ]]; then
  read -r _ _ _ current_port <<< "$SSH_CONNECTION"
  [[ "$current_port" == "$SSH_PORT" ]] || die "Gunakan port SSH sesi ini ($current_port)."
fi
# Refuse conflicting distro packages instead of removing a running installation.
for package in docker.io docker-compose docker-compose-v2 docker-doc docker-buildx podman-docker containerd runc; do
  if dpkg-query -W -f='${Status}' "$package" 2>/dev/null | grep -x 'install ok installed' >/dev/null; then
    die "Paket $package bertentangan: tinjau panduan migrasi Docker sebelum provisioning."
  fi
done
TEMP_DIR="$(mktemp -d /tmp/frameselect-provision.XXXXXX)"
trap 'rm -rf -- "$TEMP_DIR"' EXIT
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl gnupg unzip groff less git sudo openssh-server unattended-upgrades ufw age

if ! id "$DEPLOY_USER" >/dev/null 2>&1; then
  useradd --create-home --shell /bin/bash "$DEPLOY_USER"
  echo "User deploy dibuat: $DEPLOY_USER (password terkunci)."
fi
usermod -aG sudo "$DEPLOY_USER"
DEPLOY_HOME="$(getent passwd "$DEPLOY_USER" | cut -d: -f6)"
[[ "$DEPLOY_HOME" == /* && "$DEPLOY_HOME" != / && "$DEPLOY_HOME" != /root ]] || die "Direktori home deploy tidak aman."
[[ ! -L "$DEPLOY_HOME/.ssh" && ! -L "$DEPLOY_HOME/.ssh/authorized_keys" ]] || die "Path SSH key berupa symlink ditolak."
install -d -m 0700 -o "$DEPLOY_USER" -g "$(id -gn "$DEPLOY_USER")" "$DEPLOY_HOME/.ssh"
if [[ -s /root/.ssh/authorized_keys ]]; then
  touch "$DEPLOY_HOME/.ssh/authorized_keys"
  while IFS= read -r key || [[ -n "$key" ]]; do
    [[ -n "$key" ]] || continue
    grep -qxF -- "$key" "$DEPLOY_HOME/.ssh/authorized_keys" || printf '%s\n' "$key" >> "$DEPLOY_HOME/.ssh/authorized_keys"
  done < /root/.ssh/authorized_keys
fi
if [[ -f "$DEPLOY_HOME/.ssh/authorized_keys" ]]; then
  chown "$DEPLOY_USER:$(id -gn "$DEPLOY_USER")" "$DEPLOY_HOME/.ssh/authorized_keys"
  chmod 0600 "$DEPLOY_HOME/.ssh/authorized_keys"
fi
# Key-only administration needs sudo without a local password. Treat this account
# as root-equivalent; do not grant it to untrusted operators or add Docker group.
printf '%s ALL=(ALL:ALL) NOPASSWD: ALL\n' "$DEPLOY_USER" > "$TEMP_DIR/sudoers"
visudo -cf "$TEMP_DIR/sudoers"
install -m 0440 "$TEMP_DIR/sudoers" "/etc/sudoers.d/90-frameselect-$DEPLOY_USER"

cat > /etc/apt/apt.conf.d/52frameselect-unattended <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
Unattended-Upgrade::Allowed-Origins {
  "${distro_id}:${distro_codename}-security";
  "${distro_id}ESMApps:${distro_codename}-apps-security";
  "${distro_id}ESM:${distro_codename}-infra-security";
};
Unattended-Upgrade::Automatic-Reboot "false";
EOF
systemctl enable --now apt-daily.timer apt-daily-upgrade.timer

install -d -m 0755 /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o "$TEMP_DIR/docker.asc"
install -m 0644 "$TEMP_DIR/docker.asc" /etc/apt/keyrings/docker.asc
cat > /etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: noble
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker
if ! command -v aws >/dev/null || ! aws --version 2>&1 | grep '^aws-cli/2\.' >/dev/null; then
  command -v aws >/dev/null && die "AWS CLI yang ada bukan v2; migrasikan secara manual."
  curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-${AWS_ARCH}.zip" -o "$TEMP_DIR/awscliv2.zip"
  unzip -q "$TEMP_DIR/awscliv2.zip" -d "$TEMP_DIR"
  "$TEMP_DIR/aws/install" --bin-dir /usr/local/bin --install-dir /usr/local/aws-cli --update
fi
aws --version
docker compose version

SWAP_STATUS="Swap yang ada dipertahankan"
if [[ -z "$(swapon --show --noheadings)" ]]; then
  if [[ ! -e /swapfile ]]; then
    # No sparse file: use dd for filesystems where fallocate swap is unsupported.
    dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
    chmod 0600 /swapfile
    mkswap /swapfile
  else
    [[ -f /swapfile && ! -L /swapfile ]] || die "/swapfile yang ada tidak aman."
    [[ "$(stat -c %s /swapfile)" -eq 2147483648 ]] || die "/swapfile yang ada bukan 2 GiB; periksa secara manual."
    [[ "$(blkid -p -s TYPE -o value /swapfile)" == swap ]] || die "/swapfile yang ada bukan swap; penimpaan ditolak."
    chmod 0600 /swapfile
  fi
  swapon /swapfile
  SWAP_STATUS="/swapfile 2 GiB diaktifkan"
fi
if swapon --show=NAME --noheadings | grep -x /swapfile >/dev/null; then
  grep -Eq '^[[:space:]]*/swapfile[[:space:]]' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
warn "Enkripsi swap tidak dikonfigurasi: gunakan enkripsi disk provider atau swap terenkripsi sesuai docs/operations.md."

[[ ! -L /opt/frameselect ]] || die "Direktori aplikasi berupa symlink ditolak."
install -d -m 0755 -o "$DEPLOY_USER" -g "$(id -gn "$DEPLOY_USER")" /opt/frameselect
if [[ -e /opt/frameselect/.env.production || -L /opt/frameselect/.env.production ]]; then
  [[ -f /opt/frameselect/.env.production && ! -L /opt/frameselect/.env.production ]] || die "Path .env.production tidak aman."
  chown root:root /opt/frameselect/.env.production
  chmod 0600 /opt/frameselect/.env.production
fi

# Allow before enabling; do not reset existing rules or change the SSH port.
ufw allow "$SSH_PORT/tcp" comment 'Frameselect SSH'
ufw default deny incoming
ufw default allow outgoing
ufw --force enable
SSH_STATUS="Dilewati (memerlukan --harden-ssh dan key deploy yang sudah diuji)"
if "$HARDEN_SSH" && [[ -s "$DEPLOY_HOME/.ssh/authorized_keys" ]]; then
  SSH_CONFIG=/etc/ssh/sshd_config.d/00-frameselect-hardening.conf
  [[ ! -L "$SSH_CONFIG" ]] || die "Konfigurasi SSH berupa symlink ditolak."
  [[ ! -e "$SSH_CONFIG" ]] || cp -p "$SSH_CONFIG" "$TEMP_DIR/ssh.previous"
  cat > "$SSH_CONFIG" <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
PubkeyAuthentication yes
EOF
  if ! sshd -t || ! sshd -T | grep -x 'permitrootlogin no' >/dev/null || ! sshd -T | grep -x 'passwordauthentication no' >/dev/null; then
    if [[ -f "$TEMP_DIR/ssh.previous" ]]; then cp -p "$TEMP_DIR/ssh.previous" "$SSH_CONFIG"; else rm -f "$SSH_CONFIG"; fi
    die "Validasi SSH gagal; konfigurasi sebelumnya dipulihkan; reload tidak dijalankan."
  fi
  systemctl reload ssh
  SSH_STATUS="Login password, keyboard-interactive, dan root dinonaktifkan; sshd divalidasi dan direload"
else
  warn "Hardening SSH dilewati. Uji login key deploy dan sudo di terminal KEDUA, lalu ulangi dengan --harden-ssh."
fi
cat <<EOF

Provisioning selesai (aman untuk diulang):
  Administrator deploy: $DEPLOY_USER (sudo tanpa password; setara root)
  Direktori aplikasi: /opt/frameselect; isi file secret yang ada dipertahankan
  Terpasang: Docker Engine/Compose, age, AWS CLI v2, UFW, pembaruan keamanan
  Swap: $SWAP_STATUS
  SSH: $SSH_STATUS
  Firewall: tolak incoming; izinkan SSH TCP $SSH_PORT; aturan lama dipertahankan

Langkah manual berikutnya:
  Biarkan sesi ini terbuka. Uji SSH + sudo sebagai $DEPLOY_USER di terminal kedua.
  Periksa 'ufw status verbose'; hapus aturan allow non-SSH lama secara manual.
  Batasi SSH ke IP admin di firewall provider (termasuk IPv6).
  Verifikasi enkripsi disk/swap, akses console recovery, dan jadwal reboot.
  Ikuti docs/deploy-checklist.md untuk repo, secret, layanan eksternal, dan timer.
  Script ini tidak mengonfigurasi Docker TCP socket atau port web/database.
EOF
