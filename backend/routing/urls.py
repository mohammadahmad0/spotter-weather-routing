from django.urls import path

from . import views

urlpatterns = [
    path("api/plan/", views.plan, name="plan"),
    path("api/health/", views.health, name="health"),
    path("", views.IndexView.as_view(), name="index"),
]
