# 📋 adb shell 内部命令速查手册

> 进入 `adb shell` 之后执行的设备侧命令，聚焦驱动调试：输入事件、音频、传感器、TP、Camera、GPIO/I2C、功耗频率等，按场景分类。

---

## 🎛️ 一、输入事件 getevent / sendevent

```
# 实时打印所有输入设备事件（-l 显示可读的名称）
getevent
getevent -l

# 只监听指定设备（先 add-device 过滤）
getevent /dev/input/event0
getevent -l /dev/input/event1

# 查看所有输入设备列表
cat /proc/bus/input/devices
getevent -p              # 查看每个设备支持的 event type/code

# 向输入设备写入事件（sendevent 模拟）
sendevent /dev/input/event1 1 330 1      # BTN_TOUCH down
sendevent /dev/input/event1 3 0 540      # ABS_X
sendevent /dev/input/event1 3 1 960      # ABS_Y
sendevent /dev/input/event1 0 0 0        # SYN_REPORT
```

---

## 🔊 二、音频 tinymix / tinyplay / tinycap

```
# 查看所有音频控件（mixer kcontrol）
tinymix
tinymix | grep aw87xxx_profile_switch_

# 设置控件值（功放/通路切换）
tinymix 'aw87xxx_profile_switch_0' Music
tinymix 'aw87xxx_profile_switch_0' Off
tinymix 'SPK' 1
tinymix 'PGA' 30

# 读取单个控件当前值
tinymix 'aw87xxx_profile_switch_0'

# 播放音频文件（PCM）
tinyplay /data/test.wav

# 录音到文件
tinycap /data/record.wav

# 查看声卡/控件（ALSA 层）
cat /proc/asound/cards
cat /proc/asound/pcm
ls /dev/snd/
```

---

## 📱 三、系统属性 getprop / setprop

```
# 查看属性
getprop
getprop ro.build.version.sdk
getprop ro.build.version.release
getprop ro.vendor.api_level
getprop ro.product.model
getprop | grep camera

# 设置属性（需要 root，通常需配合 remount/setenforce 0）
setprop xxx.yyy.zzz 1
setprop vendor.mtk.camera.app.filter.picture.size 0
setprop persist.sys.xxx 1          # persist 前缀会持久化保存
```

---

## 💻 四、进程 / 内存 / CPU

```
# 进程列表
ps
ps -A
ps -ef | grep xxx

# 实时 CPU/内存占用
top
top -n 1
top -p <pid>

# 内存
free
free -m
cat /proc/meminfo

# 进程内存
cat /proc/<pid>/status
cat /proc/<pid>/maps

# 结束进程
kill <pid>
kill -9 <pid>
```

---

## 📂 五、文件 / 目录操作

```
# 查看文件
ls -l
ls -lZ                        # 带 SELinux 安全上下文
ls -li                        # 带 inode
cat xxx
cat xxx | grep xxx

# 查找
find / -name "hall*.ko"
find /vendor -name "*.xml"

# 磁盘占用
df -h
du -sh /data/*
du -sh /system/*

# 文件权限 / 属主
chmod 777 /dev/ttyS2
chown root:root xxx

# 挂载信息
mount
df
```

---

## 🧲 六、传感器

```
# 查看传感器服务信息
dumpsys sensorservice

# 查看 sensor 设备列表
ls /sys/bus/iio/devices/
ls /sys/class/sensors/

# 读取传感器原始数据（各平台节点不同）
cat /sys/bus/iio/devices/iio:device0/in_accel_x_raw
cat /sys/class/input/eventX   # 部分走 input 子系统

# 霍尔传感器
lsmod | grep hall
cat /proc/interrupts | grep hall
dmesg -w | grep hall

# Gsensor 实时日志（展锐平台）
cat /dev/slog_ch
echo "4 2" > /sys/class/sprd_sensorhub/sensor_hub/logctl
```

---

## 🖐️ 七、TP 触摸调试

```
# 进入 TP 参数目录（MTK 平台）
cd /proc/android_touch
cat vendor
cat fw_version

# 示例输出：
# IC = HX83102J
# FW_VER = 0x8403
# TOUCH_VER = 0xA5

# 其他平台常见节点
cat /sys/bus/i2c/devices/xxx/fw_version
cat /proc/gt1x_config
```

---

## 📷 八、Camera 调试

```
# 查看 Camera Sensor 识别情况（展锐平台）
sentest

# 查询已注册的 camera
dmesg | grep -i -E "camera|imgsensor|sensor|gc08|ov13|bf28|hi13"
cat /proc/driver/icatch*         # 部分平台

# Luma 控制
echo 1 > /sys/devices/platform/gc6133_luma/camera2_luma
cat /sys/devices/platform/gc6133_luma/camera2_luma

# 关闭 camera 分辨率过滤（MTK）
setprop vendor.mtk.camera.app.filter.picture.size 0
am force-stop com.mediatek.camera
```

---

## ⚙️ 九、GPIO / I2C / 中断 / 内核模块

```
# 查看所有 GPIO 状态
cat /sys/kernel/debug/gpio

# 查看 pinctrl 引脚配置
cat /sys/kernel/debug/pinctrl/*/pins

# I2C 设备扫描
i2cdetect -y 2
i2cdetect -l

# 中断信息
cat /proc/interrupts
cat /proc/interrupts | grep hall

# 内核模块
lsmod
insmod xxx.ko
rmmod xxx.ko

# 内核配置查询
zcat /proc/config.gz | grep VIBRATOR
```

---

## 🌡️ 十、功耗 / 频率 / 温度

```
# CPU 频率
cat /sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq
cat /sys/devices/system/cpu/cpu0/cpufreq/scaling_available_frequencies

# CPU 核在线状态
cat /sys/devices/system/cpu/online

# 温度
cat /sys/class/thermal/thermal_zone0/temp
cat /sys/class/thermal/thermal_zone*/type

# 功耗
dumpsys power
dumpsys batterystats
cat /sys/class/power_supply/battery/uevent
```

---

## 📶 十一、网络

```
# 查看网络配置
ifconfig
ip addr
ip route

# 测试连通性
ping 192.168.1.1
ping -c 4 www.baidu.com

# 端口 / 连接
netstat -an
netstat -an | grep 5555

# DNS 解析（需 busybox）
nslookup www.baidu.com
```

---

## 🖥️ 十二、屏幕 / 显示

```
# 分辨率 / 密度
wm size
wm density
wm size 1080x2340
wm density 420

# 截图 / 录屏
screencap /sdcard/screen.png
screenrecord /sdcard/demo.mp4
screenrecord --time-limit 10 /sdcard/demo.mp4
```

---

## 🛡️ 十三、权限 / SELinux

```
# 查看 / 设置 SELinux 状态
getenforce
setenforce 0
setenforce 1

# 查看 SELinux 拒绝日志（avc）
dmesg | grep avc
cat /proc/kmsg | grep avc

# 修改设备节点权限
chmod 777 /dev/ttyS2
chmod 666 /dev/i2c-2
```

---

## 📜 十四、日志（shell 内）

```
# logcat（shell 内）
logcat
logcat | grep SensorHub
logcat -b all -v threadtime
logcat -c

# 内核日志
dmesg
dmesg -w                     # 实时
dmesg | grep -i scp
dmesg | grep avc

# 上次启动内核日志（重启前崩溃排查）
cat /proc/last_kmsg

# 实时抓取
cat /dev/scp                 # SCP 日志
cat /dev/slog_ch             # sensorhub 日志
```

---

## 🧰 十五、其他高频工具

```
# 实时查看文件变化
tail -f xxx
tail -n 100 xxx

# 查看设备挂载的分区
ls /dev/block/
ls -l /dev/block/platform/bootdevice/by-name/    # 按名字查看分区

# 读取系统信息
cat /proc/version          # 内核版本
uname -a
cat /proc/ufs_debug | grep gear    # UFS 速率（MTK）

# busybox（root 后可安装，提供完整 Linux 工具集）
busybox
```

---

> 💡 **提示**：进入设备 shell 后很多节点读写需要 root 权限，通常先 `adb root && adb remount`，必要时 `setenforce 0`。`getevent`、`tinymix`、`dmesg`、`cat /proc`、`/sys` 是驱动调试最高频的几类。
