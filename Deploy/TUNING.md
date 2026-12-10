# Making the proxy fast

Software limits are already tuned (TCP_NODELAY, DNS cache, 64-thread DNS pool, 64 KB frames, no WebSocket
compression, cached assets). What is left is mostly the network path. In order of impact:

1. **Run your own Node Wisp (`Deploy/`) and set `WISP_ORIGIN`.** The built-in Worker Wisp is capped by
   Cloudflare's outbound TCP limits. A VPS is the biggest single speed-up.
2. **Put the VPS near your users and near a big peering point** (the same region as most of your users).
   Every page load is dozens of round trips, so latency matters more than bandwidth.
3. **Enable BBR on the VPS** (helps on lossy / long links):
   ```
   echo "net.core.default_qdisc=fq"            | sudo tee -a /etc/sysctl.d/99-halo.conf
   echo "net.ipv4.tcp_congestion_control=bbr"  | sudo tee -a /etc/sysctl.d/99-halo.conf
   echo "net.ipv4.tcp_fastopen=3"              | sudo tee -a /etc/sysctl.d/99-halo.conf
   echo "net.core.somaxconn=4096"              | sudo tee -a /etc/sysctl.d/99-halo.conf
   sudo sysctl --system
   ```
4. **Give it a real CPU and 1 Gbit+ port.** TLS in Caddy plus WebSocket framing is CPU-bound on 1 vCPU boxes.
5. Do **not** raise `WISP_BUFFER` or the stream limits: Wisp flow control only covers uploads, so bigger values
   add memory use, not speed (see CHANGES.md).

Check what you actually get with `npm run bench`.
