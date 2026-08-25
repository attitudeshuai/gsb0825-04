<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { message } from 'ant-design-vue'
import { useAuthStore } from '@/stores/auth'
import { login } from '@/services/auth'
import type { LoginForm } from '@/types'

const router = useRouter()
const authStore = useAuthStore()

const formRef = ref()
const loading = ref(false)
const formData = ref<LoginForm>({
  username: '',
  password: ''
})

const rules = {
  username: [{ required: true, message: '请输入用户名', trigger: 'blur' }],
  password: [{ required: true, message: '请输入密码', trigger: 'blur' }]
}

const handleLogin = async () => {
  try {
    await formRef.value.validate()
    loading.value = true
    
    const response = await login(formData.value)
    if (response.success) {
      authStore.setAuth(response.data.token, response.data.user)
      message.success('登录成功')
      router.push('/dashboard')
    }
  } catch (error) {
    console.error('Login error:', error)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="login-container">
    <div class="login-card">
      <div class="login-logo">
        <DashboardOutlined class="logo-icon" />
        <h1>生产排程系统</h1>
        <p style="color: rgba(0,0,0,0.45); margin-top: 8px;">Production Scheduling System</p>
      </div>
      
      <a-form
        ref="formRef"
        :model="formData"
        :rules="rules"
        layout="vertical"
        @finish="handleLogin"
      >
        <a-form-item name="username" label="用户名">
          <a-input
            v-model:value="formData.username"
            placeholder="请输入用户名"
            size="large"
          >
            <template #prefix>
              <UserOutlined />
            </template>
          </a-input>
        </a-form-item>
        
        <a-form-item name="password" label="密码">
          <a-input-password
            v-model:value="formData.password"
            placeholder="请输入密码"
            size="large"
            @pressEnter="handleLogin"
          >
            <template #prefix>
              <LockOutlined />
            </template>
          </a-input-password>
        </a-form-item>
        
        <a-form-item>
          <a-button
            type="primary"
            html-type="submit"
            size="large"
            block
            :loading="loading"
          >
            登 录
          </a-button>
        </a-form-item>
      </a-form>
      
      <div style="text-align: center; margin-top: 24px; color: rgba(0,0,0,0.45); font-size: 13px;">
        <p>演示账号: admin / 123456</p>
      </div>
    </div>
  </div>
</template>
