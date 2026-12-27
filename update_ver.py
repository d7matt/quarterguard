import re
with open('android/app/build.gradle', 'r') as f:
    content = f.read()

# Update versionCode
content = re.sub(r'versionCode\s+\d+', 'versionCode 412', content)
# Update versionName
content = re.sub(r'versionName\s+"[^"]+"', 'versionName "4.1.2"', content)

with open('android/app/build.gradle', 'w') as f:
    f.write(content)
print('Updated android/app/build.gradle')