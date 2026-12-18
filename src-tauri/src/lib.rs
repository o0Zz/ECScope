use tauri::Emitter;
use serde::{Serialize, Deserialize};
use std::fs;
use std::process::Command;
use std::io::Write;
use std::sync::atomic::{AtomicBool, Ordering};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt};

static CANCEL_FLAG: AtomicBool = AtomicBool::new(false);

#[tauri::command]
fn cancel_transfer() {
    CANCEL_FLAG.store(true, Ordering::Relaxed);
}

#[derive(Serialize)]
struct AwsFiles {
    credentials: String,
    config: String,
}

/// The config the app reads and the settings page writes: `~/.ecscope/ecscope.config.json` on every OS,
/// because the install folder is read-only (MSI, deb, rpm) or replaced by updates (macOS bundle).
fn config_path() -> Result<std::path::PathBuf, String> {
    let home = dirs::home_dir().ok_or("Cannot determine home directory")?;
    Ok(home.join(".ecscope").join("ecscope.config.json"))
}

/// Where the config lived before `~/.ecscope`: next to the executable, else the working directory.
fn legacy_config_paths() -> Vec<std::path::PathBuf> {
    [
        std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.to_path_buf())),
        std::env::current_dir().ok(),
    ]
    .into_iter()
    .flatten()
    .map(|d| d.join("ecscope.config.json"))
    .collect()
}

/// Copy the first legacy config found to `config`, once: never overwrites `config`.
fn adopt_legacy_config(legacy: &[std::path::PathBuf], config: &std::path::Path) -> std::io::Result<()> {
    if config.exists() {
        return Ok(());
    }
    let Some(old) = legacy.iter().find(|p| p.exists()) else {
        return Ok(());
    };
    if let Some(dir) = config.parent() {
        fs::create_dir_all(dir)?;
    }
    fs::copy(old, config).map(|_| ())
}

/// Replace `path` with `content` through a temporary file, so a failed write never leaves half a config.
fn write_config(path: &std::path::Path, content: &str) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, content)?;
    fs::rename(&tmp, path)
}

/// The config file's content, or `None` when there is none yet (set up from the settings page).
#[tauri::command]
fn read_app_config() -> Result<Option<String>, String> {
    let path = config_path()?;
    adopt_legacy_config(&legacy_config_paths(), &path)
        .map_err(|e| format!("Failed to copy the config to {}: {}", path.display(), e))?;
    if !path.exists() {
        return Ok(None);
    }
    fs::read_to_string(&path)
        .map(Some)
        .map_err(|e| format!("Failed to read {}: {}", path.display(), e))
}

#[tauri::command]
fn write_app_config(content: String) -> Result<(), String> {
    let path = config_path()?;
    write_config(&path, &content).map_err(|e| format!("Failed to save {}: {}", path.display(), e))
}

#[tauri::command]
fn app_config_path() -> Result<String, String> {
    config_path().map(|p| p.display().to_string())
}

/// Show the config file in Explorer / Finder / the file manager.
#[tauri::command]
fn reveal_app_config() -> Result<(), String> {
    let path = config_path()?;
    let target = if path.exists() { path } else { path.parent().unwrap().to_path_buf() };
    tauri_plugin_opener::reveal_item_in_dir(&target).map_err(|e| e.to_string())
}

#[tauri::command]
fn read_aws_files() -> Result<AwsFiles, String> {
    let home = dirs::home_dir().ok_or("Cannot determine home directory")?;
    let aws_dir = home.join(".aws");

    let cred_path = aws_dir.join("credentials");
    let config_path = aws_dir.join("config");

    let credentials = fs::read_to_string(&cred_path)
        .map_err(|e| format!("Failed to read {}: {}", cred_path.display(), e))?;

    let config = fs::read_to_string(&config_path)
        .map_err(|e| format!("Failed to read {}: {}", config_path.display(), e))?;

    Ok(AwsFiles { credentials, config })
}

/// AWS profile names are passed as a single argv entry (no shell), but reject anything unusual anyway.
fn validate_profile(profile: &str) -> Result<(), String> {
    let ok = !profile.is_empty()
        && profile.len() <= 128
        && profile.chars().all(|c| c.is_ascii_alphanumeric() || "-_.@+/".contains(c));
    if ok { Ok(()) } else { Err(format!("Invalid AWS profile name: {}", profile)) }
}

/// `aws` CLI command that doesn't flash a console window on Windows.
fn aws_cli() -> tokio::process::Command {
    #[allow(unused_mut)]
    let mut cmd = tokio::process::Command::new("aws");
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    cmd
}

/// Resolve credentials for any profile type the AWS CLI understands (SSO, credential_process,
/// role chains, web identity…). Returns the CLI's `process` JSON format.
#[tauri::command]
async fn export_aws_credentials(profile: String) -> Result<String, String> {
    validate_profile(&profile)?;
    let out = aws_cli()
        .args(["configure", "export-credentials", "--profile", &profile, "--format", "process"])
        .stdin(std::process::Stdio::null())
        .output()
        .await
        .map_err(|e| format!("Failed to run AWS CLI (is it installed and on PATH?): {}", e))?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    Ok(String::from_utf8_lossy(&out.stdout).to_string())
}

/// Run `aws sso login` for a profile and wait for it to finish (the CLI opens the browser itself).
#[tauri::command]
async fn aws_sso_login(profile: String) -> Result<(), String> {
    validate_profile(&profile)?;
    let out = aws_cli()
        .args(["sso", "login", "--profile", &profile])
        .stdin(std::process::Stdio::null())
        .output()
        .await
        .map_err(|e| format!("Failed to run AWS CLI (is it installed and on PATH?): {}", e))?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    Ok(())
}

/// Restart after an update. Windows doesn't need it: the installer reopens the app.
#[tauri::command]
fn restart_app(app: tauri::AppHandle) {
    app.restart()
}

#[derive(Deserialize)]
struct SsmConnectParams {
    instance_id: String,
    profile: String,
    region: String,
    commands: Option<Vec<String>>,
    title: Option<String>,
}

#[derive(Deserialize)]
struct EcsExecParams {
    cluster: String,
    task_id: String,
    container: String,
    profile: String,
    region: String,
}

#[tauri::command]
fn open_ssm_session(params: SsmConnectParams) -> Result<(), String> {
    let cmd = if let Some(commands) = &params.commands {
        let commands_json: Vec<String> = commands
            .iter()
            .map(|c| format!("\"{}\"", c.replace('\\', "\\\\").replace('"', "\\\"")))
            .collect();
        let json_params = format!(r#"{{"command":[{}]}}"#, commands_json.join(","));

        let unique_id: u64 = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos() as u64;
        let params_filename = format!("ecscope_ssm_params_{}.json", unique_id);
        let params_path = std::env::temp_dir().join(&params_filename);
        {
            let mut file = fs::File::create(&params_path)
                .map_err(|e| format!("Failed to create params file: {}", e))?;
            file.write_all(json_params.as_bytes())
                .map_err(|e| format!("Failed to write params file: {}", e))?;
        }
        let params_file_ref = format!("file://{}", params_path.display());

        format!(
            "aws ssm start-session --target {} --document-name AWS-StartInteractiveCommand --parameters {} --profile {} --region {}",
            params.instance_id, params_file_ref, params.profile, params.region
        )
    } else {
        format!(
            "aws ssm start-session --target {} --profile {} --region {}",
            params.instance_id, params.profile, params.region
        )
    };

    open_in_terminal(&cmd, params.title.as_deref())
}

#[tauri::command]
fn open_ecs_exec(params: EcsExecParams) -> Result<(), String> {
    let cmd = format!(
        "aws ecs execute-command --cluster {} --task {} --container {} --interactive --command \"/bin/sh\" --profile {} --region {}",
        params.cluster, params.task_id, params.container, params.profile, params.region
    );
    open_in_terminal(&cmd, None)
}

fn open_in_terminal(cmd: &str, title: Option<&str>) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let t = title.unwrap_or("");
        Command::new("cmd")
            .args(["/c", "start", t, "cmd", "/k", cmd])
            .spawn()
            .map_err(|e| format!("Failed to open terminal: {}", e))?;
    }

    #[cfg(target_os = "macos")]
    {
        let escaped = cmd.replace('\\', "\\\\").replace('"', "\\\"");
        let script = format!("tell application \"Terminal\" to do script \"{}\"", escaped);
        Command::new("osascript")
            .args(["-e", &script])
            .spawn()
            .map_err(|e| format!("Failed to open terminal: {}", e))?;
    }

    #[cfg(target_os = "linux")]
    {
        let terminals = ["x-terminal-emulator", "gnome-terminal", "xterm"];
        let mut launched = false;
        for term in &terminals {
            if Command::new(term)
                .args(["--", "sh", "-c", cmd])
                .spawn()
                .is_ok()
            {
                launched = true;
                break;
            }
        }
        if !launched {
            return Err("No terminal emulator found".to_string());
        }
    }

    Ok(())
}

// ─── SFTP file transfer via SSM port forwarding ───────────────────────────────
//
// Strategy: SSM opens a port-forward tunnel (EC2:22 → localhost:PORT).
// We then run `ssh ... "cat /remote"` (download) or `ssh ... "cat > /remote"` (upload)
// and stream bytes through Rust, emitting `sftp-progress` events with percent + rate
// as we go. This gives real progress for both directions without TTY tricks.
//
// For downloads: get the remote file size first via a quick `stat` SSH call so we
// can compute a real percentage.
// For uploads: local file size is known upfront.
//
// Rate is computed with a 1-second sliding window so the display stays responsive.

/// Tauri event payload emitted during a transfer.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct TransferProgress {
    percent: u32,
    rate: String,
}

/// Returned by generate_ssh_keypair.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SshKeypair {
    key_id: String,
    public_key: String,
    private_key_path: String,
}

/// Parameters for sftp_download / sftp_upload.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TransferParams {
    instance_id: String,
    profile: String,
    region: String,
    remote_path: String,
    local_path: String,
    private_key_path: String,
    username: Option<String>,
}

/// Collected SSH connection details passed to helpers.
struct SshConn {
    key_path: String,
    port_str: String,
    host: String, // "user@127.0.0.1"
}

impl SshConn {
    /// Base args shared by every ssh/scp invocation.
    fn base_args(&self) -> Vec<&str> {
        vec![
            "-i", &self.key_path,
            "-p", &self.port_str,
            "-o", "StrictHostKeyChecking=no",
            "-o", "UserKnownHostsFile=/dev/null",
            "-o", "BatchMode=yes",
        ]
    }
}

/// Generate an ephemeral Ed25519 keypair via ssh-keygen.
/// The .pub file is read and deleted; only the private key file persists until
/// the transfer completes (Rust deletes it in do_transfer).
#[tauri::command]
fn generate_ssh_keypair() -> Result<SshKeypair, String> {
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let key_id = format!("ecscope-key-{}", ts);

    let priv_path = std::env::temp_dir().join(&key_id);
    let pub_path  = std::env::temp_dir().join(format!("{}.pub", key_id));

    let out = Command::new("ssh-keygen")
        .args([
            "-t", "ed25519",
            "-f", priv_path.to_str().ok_or("Non-UTF-8 temp path")?,
            "-N", "",
            "-C", &key_id,
        ])
        .output()
        .map_err(|e| format!(
            "ssh-keygen failed to run: {}. \
             Make sure OpenSSH is installed (Windows: Settings → Optional features → OpenSSH Client).",
            e
        ))?;

    if !out.status.success() {
        return Err(format!(
            "ssh-keygen error: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }

    let public_key = fs::read_to_string(&pub_path)
        .map_err(|e| format!("Failed to read public key: {}", e))?
        .trim()
        .to_string();

    let _ = fs::remove_file(&pub_path);

    Ok(SshKeypair {
        key_id,
        public_key,
        private_key_path: priv_path
            .to_str()
            .ok_or("Non-UTF-8 temp path")?
            .to_string(),
    })
}

#[tauri::command]
async fn sftp_download(app: tauri::AppHandle, params: TransferParams) -> Result<(), String> {
    do_transfer(app, params, false).await
}

#[tauri::command]
async fn sftp_upload(app: tauri::AppHandle, params: TransferParams) -> Result<(), String> {
    do_transfer(app, params, true).await
}

async fn do_transfer(
    app: tauri::AppHandle,
    params: TransferParams,
    is_upload: bool,
) -> Result<(), String> {
    let username = params.username.as_deref().unwrap_or("ec2-user").to_string();
    let key_path = params.private_key_path.clone();

    let local_port = find_free_port()
        .map_err(|e| format!("Could not find a free local port: {}", e))?;

    let mut tunnel = tokio::process::Command::new("aws")
        .args([
            "ssm", "start-session",
            "--target",        &params.instance_id,
            "--document-name", "AWS-StartPortForwardingSession",
            "--parameters",    &format!(
                r#"{{"portNumber":["22"],"localPortNumber":["{}"]}}"#,
                local_port
            ),
            "--profile", &params.profile,
            "--region",  &params.region,
        ])
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|e| format!("Failed to start SSM tunnel: {}", e))?;

    // Reset the cancel flag for this new transfer
    CANCEL_FLAG.store(false, Ordering::Relaxed);

    let conn = SshConn {
        key_path: key_path.clone(),
        port_str: local_port.to_string(),
        host: format!("{}@127.0.0.1", username),
    };

    let result = async {
        wait_for_port(local_port, 30).await?;
        if is_upload {
            run_upload(&app, &conn, &params.local_path, &params.remote_path).await
        } else {
            run_download(&app, &conn, &params.remote_path, &params.local_path).await
        }
    }
    .await;

    let _ = tunnel.kill().await;
    let _ = fs::remove_file(&key_path);

    result
}

/// Drain a child's stderr in the background to prevent deadlock.
fn drain_stderr(stderr: tokio::process::ChildStderr) -> tokio::task::JoinHandle<String> {
    tokio::spawn(async move {
        let mut s = String::new();
        let _ = tokio::io::BufReader::new(stderr).read_to_string(&mut s).await;
        s
    })
}

/// Wait for an SSH child to exit and return an error if it failed.
async fn wait_child(
    mut child: tokio::process::Child,
    stderr_task: tokio::task::JoinHandle<String>,
    op_name: &str,
) -> Result<(), String> {
    let status = child.wait().await
        .map_err(|e| format!("ssh wait failed: {}", e))?;
    let stderr_str = stderr_task.await.unwrap_or_default();
    if !status.success() {
        return Err(format!(
            "{} failed: {}",
            op_name,
            if stderr_str.trim().is_empty() { "ssh exited with non-zero status".to_string() }
            else { stderr_str.trim().to_string() }
        ));
    }
    Ok(())
}

/// Stream bytes from `reader` to `writer`, emitting sftp-progress events.
/// Checks CANCEL_FLAG each iteration; returns `Err("Transfer cancelled")` if set.
/// Emits a final 100% event on success.
async fn stream_with_progress(
    app: &tauri::AppHandle,
    reader: &mut (impl AsyncReadExt + Unpin),
    writer: &mut (impl AsyncWriteExt + Unpin),
    total_bytes: u64,
) -> Result<u64, String> {
    let mut buf = vec![0u8; 65536];
    let mut transferred: u64 = 0;
    let start = tokio::time::Instant::now();
    let mut last_emit = tokio::time::Instant::now();
    let mut window_bytes: u64 = 0;
    let mut window_start = tokio::time::Instant::now();
    let mut current_rate: f64 = 0.0;

    loop {
        if CANCEL_FLAG.load(Ordering::Relaxed) {
            return Err("Transfer cancelled".to_string());
        }

        let n = reader.read(&mut buf).await
            .map_err(|e| format!("Read error: {}", e))?;
        if n == 0 { break; }

        writer.write_all(&buf[..n]).await
            .map_err(|e| format!("Write error: {}", e))?;

        transferred += n as u64;
        window_bytes += n as u64;

        if window_start.elapsed().as_secs_f64() >= 1.0 {
            current_rate = window_bytes as f64 / window_start.elapsed().as_secs_f64();
            window_bytes = 0;
            window_start = tokio::time::Instant::now();
        }

        if last_emit.elapsed().as_millis() >= 200 {
            let display_rate = if current_rate > 0.0 {
                current_rate
            } else {
                transferred as f64 / start.elapsed().as_secs_f64().max(0.1)
            };
            let percent = if total_bytes > 0 {
                ((transferred * 100) / total_bytes).min(100) as u32
            } else { 0 };
            let _ = app.emit("sftp-progress", TransferProgress {
                percent,
                rate: format_rate(display_rate),
            });
            last_emit = tokio::time::Instant::now();
        }
    }

    let avg = transferred as f64 / start.elapsed().as_secs_f64().max(0.001);
    let _ = app.emit("sftp-progress", TransferProgress { percent: 100, rate: format_rate(avg) });

    Ok(transferred)
}

async fn run_download(
    app: &tauri::AppHandle,
    conn: &SshConn,
    remote_path: &str,
    local_path: &str,
) -> Result<(), String> {
    let quoted = shell_quote(remote_path);

    let size_out = tokio::process::Command::new("ssh")
        .args(conn.base_args())
        .arg(&conn.host)
        .arg(format!("stat -c %s {}", quoted))
        .output().await
        .map_err(|e| format!("ssh stat failed: {}", e))?;
    let total_bytes: u64 = String::from_utf8_lossy(&size_out.stdout)
        .trim().parse().unwrap_or(0);

    let mut child = tokio::process::Command::new("ssh")
        .args(conn.base_args())
        .arg(&conn.host)
        .arg(format!("cat {}", quoted))
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .map_err(|e| format!("ssh failed to run: {}. Make sure OpenSSH is installed.", e))?;

    let mut stdout = child.stdout.take().ok_or("No stdout handle")?;
    let stderr_task = drain_stderr(child.stderr.take().ok_or("No stderr handle")?);
    let mut local_file = tokio::fs::File::create(local_path).await
        .map_err(|e| format!("Cannot create local file '{}': {}", local_path, e))?;

    let result = stream_with_progress(app, &mut stdout, &mut local_file, total_bytes).await;
    drop(local_file);

    let result = match result {
        Ok(_) => wait_child(child, stderr_task, "Download").await,
        Err(e) => Err(e),
    };
    if result.is_err() {
        let _ = tokio::fs::remove_file(local_path).await;
    }
    result
}

async fn run_upload(
    app: &tauri::AppHandle,
    conn: &SshConn,
    local_path: &str,
    remote_path: &str,
) -> Result<(), String> {
    let quoted = shell_quote(remote_path);

    let total_bytes = tokio::fs::metadata(local_path).await
        .map_err(|e| format!("Cannot stat '{}': {}", local_path, e))?.len();

    let mut child = tokio::process::Command::new("ssh")
        .args(conn.base_args())
        .arg(&conn.host)
        .arg(format!("cat > {}", quoted))
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .map_err(|e| format!("ssh failed to run: {}. Make sure OpenSSH is installed.", e))?;

    let mut stdin = child.stdin.take().ok_or("No stdin handle")?;
    let stderr_task = drain_stderr(child.stderr.take().ok_or("No stderr handle")?);
    let mut local_file = tokio::fs::File::open(local_path).await
        .map_err(|e| format!("Cannot open '{}': {}", local_path, e))?;

    let result = stream_with_progress(app, &mut local_file, &mut stdin, total_bytes).await;
    drop(stdin); // Signal EOF to remote cat

    result?;
    wait_child(child, stderr_task, "Upload").await
}

fn format_rate(bytes_per_sec: f64) -> String {
    if bytes_per_sec >= 1_048_576.0 {
        format!("{:.1} MB/s", bytes_per_sec / 1_048_576.0)
    } else if bytes_per_sec >= 1_024.0 {
        format!("{:.0} KB/s", bytes_per_sec / 1_024.0)
    } else {
        format!("{:.0} B/s", bytes_per_sec)
    }
}

/// Wrap a shell argument in single quotes, escaping any embedded single quotes.
fn shell_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "'\\''"))
}

fn find_free_port() -> Result<u16, std::io::Error> {
    use std::net::TcpListener;
    Ok(TcpListener::bind("127.0.0.1:0")?.local_addr()?.port())
}

async fn wait_for_port(port: u16, timeout_secs: u64) -> Result<(), String> {
    let deadline = tokio::time::Instant::now()
        + tokio::time::Duration::from_secs(timeout_secs);

    loop {
        if tokio::net::TcpStream::connect(format!("127.0.0.1:{}", port))
            .await
            .is_ok()
        {
            return Ok(());
        }
        if tokio::time::Instant::now() > deadline {
            return Err(format!(
                "Timed out after {}s waiting for SSH tunnel on port {}. \
                 Verify the instance has SSM agent running and sshd on port 22.",
                timeout_secs, port
            ));
        }
        tokio::time::sleep(tokio::time::Duration::from_millis(300)).await;
    }
}

// ─── RDP via SSM port forwarding ──────────────────────────────────────────────
//
// SSM has no native RDP mode: open a tunnel (EC2:3389 → localhost:PORT), point the
// local RDP client at it, and close the tunnel when the client exits.

#[derive(Deserialize)]
struct RdpParams {
    instance_id: String,
    profile: String,
    region: String,
}

#[tauri::command]
async fn open_rdp_session(params: RdpParams) -> Result<(), String> {
    validate_profile(&params.profile)?;
    let port = find_free_port()
        .map_err(|e| format!("Could not find a free local port: {}", e))?;

    let mut cmd = aws_cli();
    cmd.args([
        "ssm", "start-session",
        "--target",        &params.instance_id,
        "--document-name", "AWS-StartPortForwardingSession",
        "--parameters",    &format!(
            r#"{{"portNumber":["3389"],"localPortNumber":["{}"]}}"#,
            port
        ),
        "--profile", &params.profile,
        "--region",  &params.region,
    ])
    .stdin(std::process::Stdio::null())
    .stdout(std::process::Stdio::piped())
    .stderr(std::process::Stdio::piped());
    #[cfg(unix)]
    cmd.process_group(0); // lets kill_process_tree reach session-manager-plugin

    let mut tunnel = cmd.spawn()
        .map_err(|e| format!("Failed to run AWS CLI (is it installed and on PATH?): {}", e))?;
    let mut stdout = tokio::io::BufReader::new(tunnel.stdout.take().ok_or("No stdout handle")?);
    let stderr_task = drain_stderr(tunnel.stderr.take().ok_or("No stderr handle")?);

    let ready = tokio::time::timeout(
        tokio::time::Duration::from_secs(30),
        wait_for_tunnel_ready(&mut stdout),
    )
    .await;
    match ready {
        Ok(Ok(())) => {}
        Ok(Err(output)) => {
            // stdout is closed, so the CLI is exiting: let it finish writing its error.
            let stderr = stderr_task.await.unwrap_or_default();
            kill_process_tree(&mut tunnel).await;
            let details = format!("{}\n{}", stderr.trim(), output.trim());
            return Err(format!("SSM tunnel failed: {}", details.trim()));
        }
        Err(_) => {
            kill_process_tree(&mut tunnel).await;
            return Err("Timed out after 30s waiting for the SSM tunnel".to_string());
        }
    }

    // Keep reading stdout: the plugin logs each connection and could die on a closed pipe.
    tokio::spawn(async move {
        let _ = tokio::io::copy(&mut stdout, &mut tokio::io::sink()).await;
    });

    let mut client = match start_rdp_client(port).await {
        Ok(client) => client,
        Err(e) => {
            kill_process_tree(&mut tunnel).await;
            return Err(e);
        }
    };

    tokio::spawn(async move {
        let _ = client.wait().await;
        kill_process_tree(&mut tunnel).await;
        #[cfg(target_os = "macos")]
        let _ = fs::remove_file(rdp_file_path(port));
    });

    Ok(())
}

/// Read the session-manager-plugin output until it accepts connections.
/// If the output ends first, returns what was printed as the error.
async fn wait_for_tunnel_ready(reader: &mut (impl AsyncBufReadExt + Unpin)) -> Result<(), String> {
    let mut output = String::new();
    loop {
        let line_start = output.len();
        match reader.read_line(&mut output).await {
            Ok(0) | Err(_) => return Err(output),
            Ok(_) if output[line_start..].contains("Waiting for connections") => return Ok(()),
            Ok(_) => {}
        }
    }
}

/// Kill a process and its children: `aws` runs the tunnel in a session-manager-plugin child.
/// On Unix the process must lead its own process group.
async fn kill_process_tree(child: &mut tokio::process::Child) {
    if let Some(pid) = child.id() {
        #[cfg(target_os = "windows")]
        let _ = tokio::process::Command::new("taskkill")
            .args(["/T", "/F", "/PID", &pid.to_string()])
            .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
            .output()
            .await;
        #[cfg(unix)]
        let _ = tokio::process::Command::new("kill")
            .args(["-TERM", "--", &format!("-{}", pid)])
            .output()
            .await;
    }
    let _ = child.kill().await;
}

#[cfg(target_os = "windows")]
async fn start_rdp_client(port: u16) -> Result<tokio::process::Child, String> {
    tokio::process::Command::new("mstsc")
        .arg(format!("/v:127.0.0.1:{}", port))
        .spawn()
        .map_err(|e| format!("Failed to start mstsc: {}", e))
}

#[cfg(target_os = "macos")]
fn rdp_file_path(port: u16) -> std::path::PathBuf {
    std::env::temp_dir().join(format!("ecscope-{}.rdp", port))
}

#[cfg(target_os = "macos")]
async fn start_rdp_client(port: u16) -> Result<tokio::process::Child, String> {
    let path = rdp_file_path(port);
    fs::write(&path, format!("full address:s:127.0.0.1:{}\n", port))
        .map_err(|e| format!("Failed to write {}: {}", path.display(), e))?;
    let mut child = tokio::process::Command::new("open")
        .arg("-W")
        .arg(&path)
        .spawn()
        .map_err(|e| format!("Failed to run open: {}", e))?;

    // `open` starts fine but exits right away with an error when no app handles .rdp files.
    let early_exit = tokio::time::timeout(tokio::time::Duration::from_secs(2), child.wait()).await;
    if matches!(early_exit, Ok(Ok(status)) if !status.success()) {
        let _ = fs::remove_file(&path);
        return Err("No RDP client found. Install Windows App from the Mac App Store.".to_string());
    }
    Ok(child)
}

#[cfg(target_os = "linux")]
async fn start_rdp_client(port: u16) -> Result<tokio::process::Child, String> {
    // The SDL client asks for the login in a window; xfreerdp would need a terminal.
    for client in ["sdl-freerdp3", "sdl-freerdp"] {
        if let Ok(child) = tokio::process::Command::new(client)
            .arg(format!("/v:127.0.0.1:{}", port))
            .spawn()
        {
            return Ok(child);
        }
    }
    Err("No RDP client found. Install the FreeRDP SDL client (sdl-freerdp3 or sdl-freerdp).".to_string())
}

// ─── App entry point ──────────────────────────────────────────────────────────

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            read_app_config,
            write_app_config,
            app_config_path,
            reveal_app_config,
            read_aws_files,
            export_aws_credentials,
            aws_sso_login,
            restart_app,
            open_ssm_session,
            open_ecs_exec,
            open_rdp_session,
            generate_ssh_keypair,
            sftp_download,
            sftp_upload,
            cancel_transfer,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wait_on(output: &str) -> Result<(), String> {
        tauri::async_runtime::block_on(wait_for_tunnel_ready(&mut output.as_bytes()))
    }

    fn test_dir(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("ecscope-test-{}-{}", std::process::id(), name));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn legacy_config_is_copied_once_and_never_overwrites() {
        let dir = test_dir("adopt");
        let legacy = [dir.join("exe").join("ecscope.config.json"), dir.join("cwd.json")];
        let config = dir.join(".ecscope").join("ecscope.config.json");

        adopt_legacy_config(&legacy, &config).unwrap();
        assert!(!config.exists(), "nothing to copy");

        fs::write(&legacy[1], "from cwd").unwrap();
        adopt_legacy_config(&legacy, &config).unwrap();
        assert_eq!(fs::read_to_string(&config).unwrap(), "from cwd");

        fs::create_dir_all(dir.join("exe")).unwrap();
        fs::write(&legacy[0], "next to exe").unwrap();
        adopt_legacy_config(&legacy, &config).unwrap();
        assert_eq!(fs::read_to_string(&config).unwrap(), "from cwd", "an existing config is never overwritten");

        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn next_to_exe_wins_over_cwd() {
        let dir = test_dir("order");
        let legacy = [dir.join("exe.json"), dir.join("cwd.json")];
        let config = dir.join("home").join("ecscope.config.json");
        fs::write(&legacy[0], "exe").unwrap();
        fs::write(&legacy[1], "cwd").unwrap();
        adopt_legacy_config(&legacy, &config).unwrap();
        assert_eq!(fs::read_to_string(&config).unwrap(), "exe");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn saving_creates_the_folder_then_replaces_the_file() {
        let dir = test_dir("write");
        let config = dir.join(".ecscope").join("ecscope.config.json");
        write_config(&config, "{\"a\":1}").unwrap();
        write_config(&config, "{\"a\":2}").unwrap();
        assert_eq!(fs::read_to_string(&config).unwrap(), "{\"a\":2}");
        assert!(!config.with_extension("json.tmp").exists(), "no temporary file left");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn tunnel_is_ready_once_it_waits_for_connections() {
        let output = "\nStarting session with SessionId: me-123\n\
                      Port 50000 opened for sessionId me-123.\n\
                      Waiting for connections...\n";
        assert_eq!(wait_on(output), Ok(()));
    }

    #[test]
    fn tunnel_output_is_returned_when_it_ends_before_ready() {
        let output = "Starting session with SessionId: me-123\nSetting up data channel failed\n";
        assert_eq!(wait_on(output), Err(output.to_string()));
    }
}
